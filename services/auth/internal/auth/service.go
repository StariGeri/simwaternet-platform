package auth

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/StariGeri/sim-iem-v2/services/auth/internal/jwt"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidInput        = errors.New("invalid input")
	ErrEmailExists         = errors.New("email already exists")
	ErrInvalidCredentials  = errors.New("invalid credentials")
	ErrNotFound            = errors.New("not found")
	ErrForbidden           = errors.New("forbidden")
	ErrInvalidRefreshToken = errors.New("invalid or expired refresh token")
)

const refreshTokenTTL = 7 * 24 * time.Hour

var validRoles = map[string]bool{
	"admin":    true,
	"operator": true,
	"viewer":   true,
}

type Service struct {
	db         *sql.DB
	jwtService *jwt.Service
}

func NewService(db *sql.DB, jwtService *jwt.Service) *Service {
	return &Service{db: db, jwtService: jwtService}
}

// EnsureAdmin makes sure an administrator with this email and password
// exists: the account is created if it is missing, and its password and role
// are set if they differ.
//
// This is how the first administrator comes into being. The credentials come
// from the deployment's secrets, so no password is ever part of the schema or
// the image. It runs on every start and changes nothing when the account is
// already as described, so several replicas can run it at once.
func (s *Service) EnsureAdmin(email, password string) error {
	var hash, role string
	err := s.db.QueryRow(`SELECT password_hash, role FROM users WHERE email = $1`, email).Scan(&hash, &role)
	switch {
	case err == nil:
		if role == "admin" && bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil {
			return nil
		}
	case !errors.Is(err, sql.ErrNoRows):
		return err
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		`INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')
		 ON CONFLICT (email) DO UPDATE
		 SET password_hash = EXCLUDED.password_hash, role = 'admin', updated_at = NOW()`,
		email, string(newHash),
	)
	return err
}

func (s *Service) Register(req RegisterRequest) (*AuthResponse, error) {
	if req.Email == "" || req.Password == "" {
		return nil, ErrInvalidInput
	}

	// All new registrations are viewers — admins promote via /users/{id}/role
	role := "viewer"

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), 12)
	if err != nil {
		return nil, err
	}

	var user User
	err = s.db.QueryRow(
		`INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
		 RETURNING id, email, role, created_at, updated_at`,
		req.Email, string(hash), role,
	).Scan(&user.ID, &user.Email, &user.Role, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if strings.Contains(err.Error(), "duplicate key") || strings.Contains(err.Error(), "unique constraint") {
			return nil, ErrEmailExists
		}
		return nil, err
	}

	return s.issueTokenPair(user)
}

func (s *Service) Login(req LoginRequest) (*AuthResponse, error) {
	if req.Email == "" || req.Password == "" {
		return nil, ErrInvalidInput
	}

	var user User
	err := s.db.QueryRow(
		`SELECT id, email, password_hash, role, created_at, updated_at FROM users WHERE email = $1`,
		req.Email,
	).Scan(&user.ID, &user.Email, &user.PasswordHash, &user.Role, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		return nil, ErrInvalidCredentials
	}

	return s.issueTokenPair(user)
}

func (s *Service) ListUsers() ([]User, error) {
	rows, err := s.db.Query(
		`SELECT id, email, role, created_at, updated_at FROM users ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]User, 0)
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Email, &u.Role, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func (s *Service) ChangeRole(targetID, callerID int, newRole string) (*User, error) {
	if targetID == callerID {
		return nil, ErrForbidden
	}

	if !validRoles[newRole] {
		return nil, ErrInvalidInput
	}

	var user User
	err := s.db.QueryRow(
		`UPDATE users SET role = $1, updated_at = NOW()
		 WHERE id = $2
		 RETURNING id, email, role, created_at, updated_at`,
		newRole, targetID,
	).Scan(&user.ID, &user.Email, &user.Role, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &user, nil
}

// issueTokenPair generates an access token and a refresh token, stores the
// refresh token hash in the database, and returns an AuthResponse.
func (s *Service) issueTokenPair(user User) (*AuthResponse, error) {
	accessToken, err := s.jwtService.GenerateAccessToken(user.ID, user.Email, user.Role)
	if err != nil {
		return nil, err
	}

	rawRefresh, err := jwt.GenerateRefreshToken()
	if err != nil {
		return nil, err
	}

	tokenHash := jwt.HashToken(rawRefresh)
	_, err = s.db.Exec(
		`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
		user.ID, tokenHash, time.Now().Add(refreshTokenTTL),
	)
	if err != nil {
		return nil, err
	}

	return &AuthResponse{
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		User:         user,
	}, nil
}

func (s *Service) RefreshTokens(rawRefreshToken string) (*AuthResponse, error) {
	tokenHash := jwt.HashToken(rawRefreshToken)

	var tokenID string
	var userID int
	err := s.db.QueryRow(
		`SELECT id, user_id FROM refresh_tokens
		 WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
		tokenHash,
	).Scan(&tokenID, &userID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrInvalidRefreshToken
		}
		return nil, err
	}

	// Revoke the old refresh token (rotation)
	_, err = s.db.Exec(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, tokenID)
	if err != nil {
		return nil, err
	}

	// Look up user for current role/email
	var user User
	err = s.db.QueryRow(
		`SELECT id, email, role, created_at, updated_at FROM users WHERE id = $1`, userID,
	).Scan(&user.ID, &user.Email, &user.Role, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		return nil, err
	}

	return s.issueTokenPair(user)
}

func (s *Service) Logout(rawRefreshToken string) error {
	tokenHash := jwt.HashToken(rawRefreshToken)
	_, err := s.db.Exec(
		`UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
		tokenHash,
	)
	return err
}

func (s *Service) ValidateToken(tokenString string) (*ValidateResponse, error) {
	claims, err := s.jwtService.ValidateToken(tokenString)
	if err != nil {
		return nil, err
	}

	return &ValidateResponse{
		Valid:  true,
		UserID: claims.UserID,
		Email:  claims.Email,
		Role:   claims.Role,
	}, nil
}
