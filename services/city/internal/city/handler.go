package city

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/StariGeri/sim-iem-v2/services/city/internal/middleware"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// getUserID reads X-User-ID set by the gateway auth middleware.
func getUserID(r *http.Request) (int, error) {
	raw := r.Header.Get("X-User-ID")
	if raw == "" {
		return 0, errors.New("missing X-User-ID header")
	}
	return strconv.Atoi(raw)
}

// getUserRole reads X-User-Role set by the gateway auth middleware.
func getUserRole(r *http.Request) string {
	role := r.Header.Get("X-User-Role")
	if role == "" {
		return "viewer" // safest default
	}
	return role
}

func (h *Handler) ListCities(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cities, err := h.service.ListCities(userID, role)
	if err != nil {
		log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
		middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, cities)
}

func (h *Handler) GetCity(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	city, err := h.service.GetCity(cityID, userID, role)
	if err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusOK, city)
}

func (h *Handler) DeleteCity(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	if err := h.service.DeleteCity(cityID, userID, role); err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (h *Handler) UpdateBuilding(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	buildingID, err := strconv.Atoi(chi.URLParam(r, "buildingId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid building id")
		return
	}

	var req UpdateBuildingRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	building, err := h.service.UpdateBuilding(cityID, buildingID, userID, role, req)
	if err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusOK, building)
}

func (h *Handler) GenerateCity(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	var req GenerateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	jobResp, err := h.service.GenerateCity(userID, role, req)
	if err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusAccepted, jobResp)
}

func (h *Handler) ListShares(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	shares, err := h.service.ListShares(cityID, userID, role)
	if err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusOK, shares)
}

func (h *Handler) ShareCity(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	var req ShareRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	if req.Email == "" {
		middleware.WriteError(w, http.StatusBadRequest, "email is required")
		return
	}

	share, err := h.service.ShareCity(cityID, userID, role, req.Email)
	if err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusCreated, share)
}

func (h *Handler) UnshareCity(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserID(r)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	role := getUserRole(r)

	cityID, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid city id")
		return
	}

	targetUserID, err := strconv.Atoi(chi.URLParam(r, "userId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "invalid user id")
		return
	}

	if err := h.service.UnshareCity(cityID, targetUserID, userID, role); err != nil {
		handleServiceError(w, err)
		return
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]string{"status": "unshared"})
}

func handleServiceError(w http.ResponseWriter, err error) {
	var refused *RefusedError
	if errors.As(err, &refused) {
		middleware.WriteError(w, refused.Status, refused.Message)
		return
	}
	switch {
	case errors.Is(err, ErrNotFound):
		middleware.WriteError(w, http.StatusNotFound, "not found")
	case errors.Is(err, ErrForbidden):
		middleware.WriteError(w, http.StatusForbidden, "forbidden")
	case errors.Is(err, ErrBadRequest):
		// the reason alone: the clients show it to the person who asked
		middleware.WriteError(w, http.StatusBadRequest, strings.TrimPrefix(err.Error(), ErrBadRequest.Error()+": "))
	default:
		// The client only gets a generic message, so the cause has to be in the log.
		log.Printf("internal error: %v", err)
		middleware.WriteError(w, http.StatusInternalServerError, "internal server error")
	}
}
