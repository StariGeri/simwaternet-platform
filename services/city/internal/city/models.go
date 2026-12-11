package city

import (
	"encoding/json"
	"time"
)

// --- Domain models ---

type City struct {
	ID        int        `json:"id"`
	OwnerID   *int       `json:"owner_id,omitempty"`
	Name      string     `json:"name"`
	Seed      *int       `json:"seed,omitempty"`
	Width     int        `json:"width"`
	Height    int        `json:"height"`
	Template  *string    `json:"template,omitempty"`
	InputMode *string    `json:"input_mode,omitempty"`
	CreatedAt *time.Time `json:"created_at"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
}

type Road struct {
	ID          int        `json:"id"`
	CityID      int        `json:"-"`
	StartX      float64    `json:"-"`
	StartY      float64    `json:"-"`
	EndX        float64    `json:"-"`
	EndY        float64    `json:"-"`
	Width       float64    `json:"width"`
	StartHeight float64    `json:"start_height"`
	EndHeight   float64    `json:"end_height"`
	RoadType    string     `json:"road_type"`
	Start       [2]float64 `json:"start"`
	End         [2]float64 `json:"end"`
}

type Building struct {
	ID            int             `json:"id"`
	CityID        int             `json:"-"`
	CenterX       float64         `json:"-"`
	CenterY       float64         `json:"-"`
	Width         float64         `json:"width"`
	Height        float64         `json:"height"`
	Angle         float64         `json:"angle"`
	BuildingType  string          `json:"building_type"`
	TerrainHeight *float64        `json:"terrain_height,omitempty"`
	Corners       json.RawMessage `json:"corners,omitempty"`
	ConnectionX   *float64        `json:"-"`
	ConnectionY   *float64        `json:"-"`
	Area          *float64        `json:"area,omitempty"`
	MaxOccupants  *int            `json:"max_occupants,omitempty"`
	Center        [2]float64      `json:"center"`
}

type Junction struct {
	ID          int        `json:"id"`
	CityID      int        `json:"-"`
	CoordinateX float64    `json:"-"`
	CoordinateY float64    `json:"-"`
	HeightM     float64    `json:"height_m"`
	IsSource    bool       `json:"is_source"`
	PBarMax     *float64   `json:"p_bar_max,omitempty"`
	Coordinates [2]float64 `json:"coordinates"`
}

type Pipe struct {
	ID           int      `json:"id"`
	CityID       int      `json:"-"`
	FromJunction int      `json:"from_junction"`
	ToJunction   int      `json:"to_junction"`
	DiameterM    *float64 `json:"diameter_m,omitempty"`
	LengthKm     *float64 `json:"length_km,omitempty"`
	Material     *string  `json:"material,omitempty"`
}

type Sink struct {
	ID         int `json:"id"`
	CityID     int `json:"-"`
	JunctionID int `json:"junction_id"`
	// Nullable in the schema: a sink is not always linked to a building.
	BuildingID *int `json:"building_id"`
}

// --- Share models ---

type ShareEntry struct {
	UserID int    `json:"user_id"`
	Email  string `json:"email"`
}

// --- Request models ---

// GenerateRequest is passed on to the simulation service as it is. That
// service owns the generator, so it also decides which values are valid.
type GenerateRequest struct {
	Name string `json:"name"`
	// Style of the generated city. The default style when omitted.
	Template string `json:"template,omitempty"`
	// Seed makes procedural generation reproducible. Random when omitted.
	Seed *int `json:"seed,omitempty"`
	// Sides of the generated area in metres. 1000 when omitted.
	Width  *int `json:"width,omitempty"`
	Height *int `json:"height,omitempty"`
}

type ShareRequest struct {
	Email string `json:"email"`
}

type UpdateBuildingRequest struct {
	Area         *float64 `json:"area"`
	MaxOccupants *int     `json:"max_occupants"`
}

// --- Response models ---

type CityDetailResponse struct {
	City
	Roads     []Road     `json:"roads"`
	Buildings []Building `json:"buildings"`
	Junctions []Junction `json:"junctions"`
	Pipes     []Pipe     `json:"pipes"`
	Sinks     []Sink     `json:"sinks"`
}

// JobResponse is a job as the simulation service describes it, passed on
// whole: the page that asked for a city follows the job from this answer.
type JobResponse struct {
	JobID       string     `json:"job_id"`
	Status      string     `json:"status"`
	Type        string     `json:"type"`
	CityID      *int       `json:"city_id"`
	CreatedAt   *time.Time `json:"created_at"`
	StartedAt   *time.Time `json:"started_at"`
	CompletedAt *time.Time `json:"completed_at"`
	// What was asked for: of a generation, the name, style, size and seed.
	Params map[string]any `json:"params"`
	// How far a simulation has got; empty for a generation.
	HoursDone  *int `json:"hours_done"`
	HoursTotal *int `json:"hours_total"`
}
