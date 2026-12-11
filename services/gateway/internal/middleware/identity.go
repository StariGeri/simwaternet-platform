package middleware

import "net/http"

// Identity headers carry the authenticated caller to downstream services.
// Downstream services trust them unconditionally, so the gateway must be the
// only component that ever sets them.
const (
	HeaderUserID    = "X-User-ID"
	HeaderUserEmail = "X-User-Email"
	HeaderUserRole  = "X-User-Role"
)

// StripIdentityHeaders removes any client-supplied identity headers. It must
// run before every other middleware, so that the only way these headers reach
// a downstream service is through JWTAuth after a token has been verified.
func StripIdentityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Header.Del(HeaderUserID)
		r.Header.Del(HeaderUserEmail)
		r.Header.Del(HeaderUserRole)
		next.ServeHTTP(w, r)
	})
}
