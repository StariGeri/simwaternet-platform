package main

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/StariGeri/sim-iem-v2/services/auth/internal/middleware"
)

// authHandlers is the set of HTTP handlers the auth service exposes.
type authHandlers interface {
	Register(w http.ResponseWriter, r *http.Request)
	Login(w http.ResponseWriter, r *http.Request)
	Refresh(w http.ResponseWriter, r *http.Request)
	Logout(w http.ResponseWriter, r *http.Request)
	Validate(w http.ResponseWriter, r *http.Request)
	ListUsers(w http.ResponseWriter, r *http.Request)
	ChangeRole(w http.ResponseWriter, r *http.Request)
}

func newRouter(h authHandlers) http.Handler {
	r := chi.NewRouter()

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		middleware.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "auth"})
	})

	// Public endpoints: the gateway forwards these without a token.
	r.Post("/register", h.Register)
	r.Post("/login", h.Login)
	r.Post("/refresh", h.Refresh)
	r.Post("/logout", h.Logout)
	r.Get("/validate", h.Validate)

	// User management: admin only.
	r.Route("/users", func(r chi.Router) {
		r.Use(middleware.RequireAdmin)
		r.Get("/", h.ListUsers)
		r.Patch("/{id}/role", h.ChangeRole)
	})

	return r
}
