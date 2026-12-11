package middleware

import "net/http"

// RequireAdmin blocks requests from non-admin users.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(HeaderUserRole) != "admin" {
			WriteError(w, http.StatusForbidden, "admin access required")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// WriteGuard blocks write operations (POST, PUT, PATCH, DELETE) for viewers.
// GET requests pass through for all roles (the downstream service handles row-level filtering).
func WriteGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
			role := r.Header.Get(HeaderUserRole)
			if role == "viewer" {
				WriteError(w, http.StatusForbidden, "insufficient permissions")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
