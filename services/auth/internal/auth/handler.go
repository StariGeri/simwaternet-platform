package auth

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/StariGeri/sim-iem-v2/services/auth/internal/middleware"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	var req RegisterRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	resp, err := h.service.Register(req)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidInput):
			middleware.WriteError(w, http.StatusBadRequest, "invalid input: email and password required, role must be admin/operator/viewer")
		case errors.Is(err, ErrEmailExists):
			middleware.WriteError(w, http.StatusConflict, "email already exists")
		default:
			middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}

	middleware.WriteJSON(w, http.StatusCreated, resp)
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	resp, err := h.service.Login(req)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidInput):
			middleware.WriteError(w, http.StatusBadRequest, "email and password required")
		case errors.Is(err, ErrInvalidCredentials):
			middleware.WriteError(w, http.StatusUnauthorized, "invalid credentials")
		default:
			middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}

	middleware.WriteJSON(w, http.StatusOK, resp)
}

func (h *Handler) ListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := h.service.ListUsers()
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, users)
}

func (h *Handler) ChangeRole(w http.ResponseWriter, r *http.Request) {
	callerIDStr := r.Header.Get("X-User-ID")
	if callerIDStr == "" {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	callerID, err := strconv.Atoi(callerIDStr)
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid caller id")
		return
	}

	targetID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid user id")
		return
	}

	var req ChangeRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	user, err := h.service.ChangeRole(targetID, callerID, req.Role)
	if err != nil {
		switch {
		case errors.Is(err, ErrForbidden):
			middleware.WriteError(w, http.StatusForbidden, "cannot change your own role")
		case errors.Is(err, ErrInvalidInput):
			middleware.WriteError(w, http.StatusBadRequest, "invalid role: must be admin, operator, or viewer")
		case errors.Is(err, ErrNotFound):
			middleware.WriteError(w, http.StatusNotFound, "user not found")
		default:
			middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		}
		return
	}

	middleware.WriteJSON(w, http.StatusOK, user)
}

func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	var req RefreshRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.RefreshToken == "" {
		middleware.WriteError(w, http.StatusBadRequest, "refresh_token required")
		return
	}

	resp, err := h.service.RefreshTokens(req.RefreshToken)
	if err != nil {
		if errors.Is(err, ErrInvalidRefreshToken) {
			middleware.WriteError(w, http.StatusUnauthorized, "invalid or expired refresh token")
			return
		}
		middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, resp)
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	var req RefreshRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.RefreshToken == "" {
		middleware.WriteError(w, http.StatusBadRequest, "refresh_token required")
		return
	}

	if err := h.service.Logout(req.RefreshToken); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) Validate(w http.ResponseWriter, r *http.Request) {
	authHeader := r.Header.Get("Authorization")
	if authHeader == "" || !strings.HasPrefix(authHeader, "Bearer ") {
		middleware.WriteError(w, http.StatusUnauthorized, "missing or invalid authorization header")
		return
	}

	token := strings.TrimPrefix(authHeader, "Bearer ")
	resp, err := h.service.ValidateToken(token)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "invalid token")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, resp)
}
