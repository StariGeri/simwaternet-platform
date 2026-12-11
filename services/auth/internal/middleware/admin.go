package middleware

import "net/http"

// RequireAdmin rejects any request the gateway did not mark as coming from an
// admin. The gateway already enforces this on /api/users; checking again here
// means a routing mistake in the gateway cannot expose user management.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-User-Role") != "admin" {
			WriteError(w, http.StatusForbidden, "admin access required")
			return
		}
		next.ServeHTTP(w, r)
	})
}
