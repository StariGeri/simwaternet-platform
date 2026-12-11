package main

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/middleware"
)

// upstreams are the downstream services the gateway forwards to.
type upstreams struct {
	auth http.Handler
	city http.Handler
	sim  http.Handler
}

// newRouter wires every public route of the platform.
//
// Security model: the gateway is the only public entry point. Downstream
// services trust the X-User-* identity headers, so those headers are stripped
// from every incoming request and only re-added after a token is verified.
// Routes that need no token are an explicit allowlist; nothing else on a
// downstream service is reachable anonymously.
func newRouter(jwtAuth *middleware.JWTAuth, up upstreams) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.StripIdentityHeaders)
	r.Use(middleware.CORS)
	r.Use(middleware.Logging)

	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		middleware.WriteError(w, http.StatusNotFound, "not found")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		middleware.WriteError(w, http.StatusMethodNotAllowed, "method not allowed")
	})

	// Health check (no auth)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		middleware.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "gateway"})
	})

	// Public auth endpoints (no token required). This is an allowlist on
	// purpose: the auth service also hosts user management, which must never
	// be reachable through this unauthenticated prefix.
	r.Route("/api/auth", func(r chi.Router) {
		authPublic := http.StripPrefix("/api/auth", up.auth)
		r.Method(http.MethodPost, "/register", authPublic)
		r.Method(http.MethodPost, "/login", authPublic)
		r.Method(http.MethodPost, "/refresh", authPublic)
		r.Method(http.MethodPost, "/logout", authPublic)
		r.Method(http.MethodGet, "/validate", authPublic)
	})

	// User management (token required, admin only), served by the auth
	// service under /users.
	r.Route("/api/users", func(r chi.Router) {
		r.Use(jwtAuth.Middleware)
		r.Use(middleware.RequireAdmin)
		users := http.StripPrefix("/api", up.auth)
		r.Handle("/", users)
		r.Handle("/*", users)
	})

	// City routes (token required, viewers are read-only)
	r.Route("/api/cities", func(r chi.Router) {
		r.Use(jwtAuth.Middleware)
		r.Use(middleware.WriteGuard)
		r.Handle("/*", http.StripPrefix("/api/cities", up.city))
	})

	// Simulation routes (token required, viewers are read-only)
	r.Route("/api/simulation", func(r chi.Router) {
		r.Use(jwtAuth.Middleware)
		r.Use(middleware.WriteGuard)
		r.Handle("/*", http.StripPrefix("/api/simulation", up.sim))
	})

	return r
}
