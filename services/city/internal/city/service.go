package city

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

var (
	ErrNotFound      = errors.New("not found")
	ErrForbidden     = errors.New("forbidden")
	ErrBadRequest    = errors.New("bad request")
	ErrAlreadyShared = errors.New("already shared with this user")
)

// RefusedError is a request that the simulation service refused because of
// the request itself, with the status it answered and its reason.
type RefusedError struct {
	Status  int
	Message string
}

func (e *RefusedError) Error() string {
	return fmt.Sprintf("refused by the simulation service with %d: %s", e.Status, e.Message)
}

// refusal reads the reason out of an error answer of the simulation service.
// That service answers {"detail": "reason"}, or for an invalid body
// {"detail": [{"loc": ["body", "width"], "msg": "..."}]}.
func refusal(status int, body []byte) *RefusedError {
	var answer struct {
		Detail json.RawMessage `json:"detail"`
	}
	_ = json.Unmarshal(body, &answer)

	var reason string
	if json.Unmarshal(answer.Detail, &reason) == nil && reason != "" {
		return &RefusedError{Status: status, Message: reason}
	}

	var fields []struct {
		Loc []any  `json:"loc"`
		Msg string `json:"msg"`
	}
	if json.Unmarshal(answer.Detail, &fields) == nil && len(fields) > 0 {
		reasons := make([]string, 0, len(fields))
		for _, field := range fields {
			if len(field.Loc) > 0 {
				reasons = append(reasons, fmt.Sprintf("%v: %s", field.Loc[len(field.Loc)-1], field.Msg))
			} else {
				reasons = append(reasons, field.Msg)
			}
		}
		return &RefusedError{Status: status, Message: strings.Join(reasons, "; ")}
	}
	return &RefusedError{Status: status, Message: "the request was refused"}
}

type Service struct {
	db     *sql.DB
	simURL string
}

func NewService(db *sql.DB, simURL string) *Service {
	return &Service{db: db, simURL: simURL}
}

// --- Access control helpers ---

// canAccess checks whether the user can access the given city.
func (s *Service) canAccess(cityID, userID int, role string) (bool, error) {
	var query string
	switch role {
	case "admin":
		query = `SELECT EXISTS(SELECT 1 FROM cities WHERE id = $1)`
		var exists bool
		err := s.db.QueryRow(query, cityID).Scan(&exists)
		return exists, err
	case "operator":
		query = `SELECT EXISTS(
			SELECT 1 FROM cities WHERE id = $1 AND (
				owner_id = $2 OR id IN (SELECT city_id FROM city_shares WHERE user_id = $2)
			)
		)`
	case "viewer":
		query = `SELECT EXISTS(
			SELECT 1 FROM cities WHERE id = $1 AND
				id IN (SELECT city_id FROM city_shares WHERE user_id = $2)
		)`
	default:
		return false, ErrForbidden
	}

	var exists bool
	err := s.db.QueryRow(query, cityID, userID).Scan(&exists)
	return exists, err
}

// requireOwnership is the rule for every write on a city: only its owner and
// admins may change it. A share gives read access and nothing more.
//
// A city the user cannot even see is reported as missing rather than
// forbidden, so city ids cannot be probed.
func (s *Service) requireOwnership(cityID, userID int, role string) error {
	visible, err := s.canAccess(cityID, userID, role)
	if err != nil {
		return err
	}
	if !visible {
		return ErrNotFound
	}
	if role == "admin" {
		return nil
	}
	if role != "operator" {
		return ErrForbidden
	}

	var owns bool
	err = s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM cities WHERE id = $1 AND owner_id = $2)`,
		cityID, userID).Scan(&owns)
	if err != nil {
		return err
	}
	if !owns {
		return ErrForbidden
	}
	return nil
}

// --- List ---

func (s *Service) ListCities(userID int, role string) ([]City, error) {
	var rows *sql.Rows
	var err error

	switch role {
	case "admin":
		rows, err = s.db.Query(
			`SELECT id, owner_id, name, seed, width, height, template, input_mode, created_at
			 FROM cities ORDER BY created_at DESC`)
	case "operator":
		rows, err = s.db.Query(
			`SELECT id, owner_id, name, seed, width, height, template, input_mode, created_at
			 FROM cities
			 WHERE owner_id = $1
			    OR id IN (SELECT city_id FROM city_shares WHERE user_id = $1)
			 ORDER BY created_at DESC`, userID)
	case "viewer":
		rows, err = s.db.Query(
			`SELECT id, owner_id, name, seed, width, height, template, input_mode, created_at
			 FROM cities
			 WHERE id IN (SELECT city_id FROM city_shares WHERE user_id = $1)
			 ORDER BY created_at DESC`, userID)
	default:
		return nil, ErrForbidden
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cities := make([]City, 0)
	for rows.Next() {
		var c City
		if err := rows.Scan(&c.ID, &c.OwnerID, &c.Name, &c.Seed, &c.Width, &c.Height,
			&c.Template, &c.InputMode, &c.CreatedAt); err != nil {
			return nil, err
		}
		cities = append(cities, c)
	}
	return cities, rows.Err()
}

// --- Get city detail ---

func (s *Service) GetCity(cityID, userID int, role string) (*CityDetailResponse, error) {
	ok, err := s.canAccess(cityID, userID, role)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}

	// Load city
	var c City
	err = s.db.QueryRow(
		`SELECT id, owner_id, name, seed, width, height, template, input_mode, created_at
		 FROM cities WHERE id = $1`, cityID,
	).Scan(&c.ID, &c.OwnerID, &c.Name, &c.Seed, &c.Width, &c.Height,
		&c.Template, &c.InputMode, &c.CreatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	resp := &CityDetailResponse{City: c}

	// Load roads
	resp.Roads, err = s.loadRoads(cityID)
	if err != nil {
		return nil, err
	}

	// Load buildings
	resp.Buildings, err = s.loadBuildings(cityID)
	if err != nil {
		return nil, err
	}

	// Load junctions
	resp.Junctions, err = s.loadJunctions(cityID)
	if err != nil {
		return nil, err
	}

	// Load pipes
	resp.Pipes, err = s.loadPipes(cityID)
	if err != nil {
		return nil, err
	}

	// Load sinks
	resp.Sinks, err = s.loadSinks(cityID)
	if err != nil {
		return nil, err
	}

	return resp, nil
}

func (s *Service) loadRoads(cityID int) ([]Road, error) {
	rows, err := s.db.Query(
		`SELECT id, start_x, start_y, end_x, end_y, width, start_height, end_height, road_type
		 FROM roads WHERE city_id = $1`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	roads := make([]Road, 0)
	for rows.Next() {
		var r Road
		if err := rows.Scan(&r.ID, &r.StartX, &r.StartY, &r.EndX, &r.EndY,
			&r.Width, &r.StartHeight, &r.EndHeight, &r.RoadType); err != nil {
			return nil, err
		}
		r.Start = [2]float64{r.StartX, r.StartY}
		r.End = [2]float64{r.EndX, r.EndY}
		roads = append(roads, r)
	}
	return roads, rows.Err()
}

// buildingColumns is the column list scanBuilding expects.
const buildingColumns = `id, center_x, center_y, width, height, angle, building_type,
	terrain_height, corners, connection_x, connection_y, area, max_occupants`

// rowScanner is satisfied by both *sql.Row and *sql.Rows.
type rowScanner interface {
	Scan(dest ...any) error
}

func scanBuilding(row rowScanner) (Building, error) {
	var b Building
	// corners is nullable, and json.RawMessage cannot scan NULL
	var corners []byte
	if err := row.Scan(&b.ID, &b.CenterX, &b.CenterY, &b.Width, &b.Height,
		&b.Angle, &b.BuildingType, &b.TerrainHeight, &corners,
		&b.ConnectionX, &b.ConnectionY, &b.Area, &b.MaxOccupants); err != nil {
		return Building{}, err
	}
	b.Corners = corners
	b.Center = [2]float64{b.CenterX, b.CenterY}
	return b, nil
}

func (s *Service) loadBuildings(cityID int) ([]Building, error) {
	rows, err := s.db.Query(
		`SELECT `+buildingColumns+` FROM buildings WHERE city_id = $1`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	buildings := make([]Building, 0)
	for rows.Next() {
		b, err := scanBuilding(rows)
		if err != nil {
			return nil, err
		}
		buildings = append(buildings, b)
	}
	return buildings, rows.Err()
}

func (s *Service) loadJunctions(cityID int) ([]Junction, error) {
	rows, err := s.db.Query(
		`SELECT id, coordinate_x, coordinate_y, height_m, is_source, p_bar_max
		 FROM junctions WHERE city_id = $1`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	junctions := make([]Junction, 0)
	for rows.Next() {
		var j Junction
		if err := rows.Scan(&j.ID, &j.CoordinateX, &j.CoordinateY, &j.HeightM,
			&j.IsSource, &j.PBarMax); err != nil {
			return nil, err
		}
		j.Coordinates = [2]float64{j.CoordinateX, j.CoordinateY}
		junctions = append(junctions, j)
	}
	return junctions, rows.Err()
}

func (s *Service) loadPipes(cityID int) ([]Pipe, error) {
	rows, err := s.db.Query(
		`SELECT id, from_junction, to_junction, diameter_m, length_km, material
		 FROM pipes WHERE city_id = $1`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	pipes := make([]Pipe, 0)
	for rows.Next() {
		var p Pipe
		if err := rows.Scan(&p.ID, &p.FromJunction, &p.ToJunction,
			&p.DiameterM, &p.LengthKm, &p.Material); err != nil {
			return nil, err
		}
		pipes = append(pipes, p)
	}
	return pipes, rows.Err()
}

func (s *Service) loadSinks(cityID int) ([]Sink, error) {
	rows, err := s.db.Query(
		`SELECT id, junction_id, building_id
		 FROM sinks WHERE city_id = $1`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	sinks := make([]Sink, 0)
	for rows.Next() {
		var sk Sink
		if err := rows.Scan(&sk.ID, &sk.JunctionID, &sk.BuildingID); err != nil {
			return nil, err
		}
		sinks = append(sinks, sk)
	}
	return sinks, rows.Err()
}

// --- Delete ---

func (s *Service) DeleteCity(cityID, userID int, role string) error {
	if err := s.requireOwnership(cityID, userID, role); err != nil {
		return err
	}

	result, err := s.db.Exec(`DELETE FROM cities WHERE id = $1`, cityID)
	if err != nil {
		return err
	}

	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// --- Update building ---

func (s *Service) UpdateBuilding(cityID, buildingID, userID int, role string, req UpdateBuildingRequest) (*Building, error) {
	if err := s.requireOwnership(cityID, userID, role); err != nil {
		return nil, err
	}
	// The simulation takes a building's water demand from its floor area.
	if req.Area != nil && *req.Area <= 0 {
		return nil, fmt.Errorf("%w: area must be greater than 0", ErrBadRequest)
	}
	if req.MaxOccupants != nil && *req.MaxOccupants < 0 {
		return nil, fmt.Errorf("%w: max_occupants must not be negative", ErrBadRequest)
	}

	b, err := scanBuilding(s.db.QueryRow(
		`UPDATE buildings SET area = COALESCE($1, area), max_occupants = COALESCE($2, max_occupants)
		 WHERE id = $3 AND city_id = $4
		 RETURNING `+buildingColumns,
		req.Area, req.MaxOccupants, buildingID, cityID,
	))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &b, nil
}

// --- Generate (proxy to simulation service) ---

func (s *Service) GenerateCity(userID int, role string, req GenerateRequest) (*JobResponse, error) {
	if role == "viewer" {
		return nil, ErrForbidden
	}

	if req.Name == "" {
		return nil, ErrBadRequest
	}

	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequest("POST", s.simURL+"/jobs/generate", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("X-User-ID", fmt.Sprintf("%d", userID))
	httpReq.Header.Set("X-User-Role", role)

	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("simulation service unavailable: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	// What the simulation service refuses because of the request itself (a
	// name that is taken, a size out of range) is the requester's to fix, so
	// its answer is passed on. Anything else is a failure on our side.
	if resp.StatusCode == http.StatusConflict || resp.StatusCode == http.StatusUnprocessableEntity {
		return nil, refusal(resp.StatusCode, respBody)
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("simulation service returned %d: %s", resp.StatusCode, string(respBody))
	}

	var jobResp JobResponse
	if err := json.Unmarshal(respBody, &jobResp); err != nil {
		return nil, err
	}
	return &jobResp, nil
}

// --- Sharing ---

func (s *Service) ShareCity(cityID, userID int, role string, email string) (*ShareEntry, error) {
	if err := s.requireOwnership(cityID, userID, role); err != nil {
		return nil, err
	}

	// Look up target user by email
	var targetID int
	err := s.db.QueryRow(`SELECT id FROM users WHERE email = $1`, email).Scan(&targetID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, fmt.Errorf("%w: no account has the email address %s", ErrBadRequest, email)
		}
		return nil, err
	}

	// Insert share (ignore duplicate)
	_, err = s.db.Exec(
		`INSERT INTO city_shares (city_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
		cityID, targetID)
	if err != nil {
		return nil, err
	}

	return &ShareEntry{UserID: targetID, Email: email}, nil
}

func (s *Service) UnshareCity(cityID, targetUserID, userID int, role string) error {
	if err := s.requireOwnership(cityID, userID, role); err != nil {
		return err
	}

	result, err := s.db.Exec(
		`DELETE FROM city_shares WHERE city_id = $1 AND user_id = $2`,
		cityID, targetUserID)
	if err != nil {
		return err
	}

	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) ListShares(cityID, userID int, role string) ([]ShareEntry, error) {
	ok, err := s.canAccess(cityID, userID, role)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}

	rows, err := s.db.Query(
		`SELECT cs.user_id, u.email
		 FROM city_shares cs JOIN users u ON u.id = cs.user_id
		 WHERE cs.city_id = $1
		 ORDER BY u.email`, cityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	shares := make([]ShareEntry, 0)
	for rows.Next() {
		var e ShareEntry
		if err := rows.Scan(&e.UserID, &e.Email); err != nil {
			return nil, err
		}
		shares = append(shares, e)
	}
	return shares, rows.Err()
}
