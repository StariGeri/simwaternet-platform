package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	gojwt "github.com/golang-jwt/jwt/v5"

	"github.com/StariGeri/sim-iem-v2/services/gateway/internal/middleware"
)

// upstreamSpy stands in for a downstream service and records what reached it.
type upstreamSpy struct {
	calls []*http.Request
}

func (u *upstreamSpy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	u.calls = append(u.calls, r.Clone(r.Context()))
	w.WriteHeader(http.StatusOK)
}

type testGateway struct {
	handler http.Handler
	key     *rsa.PrivateKey
	auth    *upstreamSpy
	city    *upstreamSpy
	sim     *upstreamSpy
}

func newTestGateway(t *testing.T) *testGateway {
	t.Helper()

	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generating key: %v", err)
	}
	der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		t.Fatalf("marshalling public key: %v", err)
	}
	jwtAuth, err := middleware.NewJWTAuth(string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})))
	if err != nil {
		t.Fatalf("creating JWT auth: %v", err)
	}

	g := &testGateway{key: key, auth: &upstreamSpy{}, city: &upstreamSpy{}, sim: &upstreamSpy{}}
	g.handler = newRouter(jwtAuth, upstreams{auth: g.auth, city: g.city, sim: g.sim})
	return g
}

func (g *testGateway) token(t *testing.T, userID int, role string) string {
	t.Helper()
	claims := middleware.Claims{
		UserID: userID,
		Email:  role + "@test.local",
		Role:   role,
		RegisteredClaims: gojwt.RegisteredClaims{
			ExpiresAt: gojwt.NewNumericDate(time.Now().Add(time.Minute)),
		},
	}
	signed, err := gojwt.NewWithClaims(gojwt.SigningMethodRS256, claims).SignedString(g.key)
	if err != nil {
		t.Fatalf("signing token: %v", err)
	}
	return signed
}

func (g *testGateway) do(method, path string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader("{}"))
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	g.handler.ServeHTTP(rec, req)
	return rec
}

func TestPublicAuthRoutesAreForwarded(t *testing.T) {
	routes := []struct{ method, path, upstreamPath string }{
		{http.MethodPost, "/api/auth/register", "/register"},
		{http.MethodPost, "/api/auth/login", "/login"},
		{http.MethodPost, "/api/auth/refresh", "/refresh"},
		{http.MethodPost, "/api/auth/logout", "/logout"},
		{http.MethodGet, "/api/auth/validate", "/validate"},
	}
	for _, rt := range routes {
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			g := newTestGateway(t)
			rec := g.do(rt.method, rt.path, nil)
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200", rec.Code)
			}
			if len(g.auth.calls) != 1 || g.auth.calls[0].URL.Path != rt.upstreamPath {
				t.Fatalf("auth service calls = %v, want one call to %s", paths(g.auth.calls), rt.upstreamPath)
			}
		})
	}
}

// The auth service also hosts user management. It must not be reachable
// through the unauthenticated /api/auth prefix.
func TestUserManagementIsNotReachableThroughPublicAuthPrefix(t *testing.T) {
	spoofed := map[string]string{"X-User-ID": "1", "X-User-Role": "admin"}
	requests := []struct{ method, path string }{
		{http.MethodGet, "/api/auth/users"},
		{http.MethodGet, "/api/auth/users/"},
		{http.MethodPatch, "/api/auth/users/2/role"},
		{http.MethodGet, "/api/auth/health"},
		{http.MethodGet, "/api/auth/login"},
	}
	for _, rq := range requests {
		t.Run(rq.method+" "+rq.path, func(t *testing.T) {
			g := newTestGateway(t)
			rec := g.do(rq.method, rq.path, spoofed)
			if rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
				t.Fatalf("status = %d, want 404 or 405", rec.Code)
			}
			if len(g.auth.calls) != 0 {
				t.Fatalf("auth service was called: %v", paths(g.auth.calls))
			}
		})
	}
}

func TestClientSuppliedIdentityHeadersNeverReachUpstream(t *testing.T) {
	g := newTestGateway(t)
	spoofed := map[string]string{"X-User-ID": "1", "X-User-Email": "admin@test.local", "X-User-Role": "admin"}

	t.Run("public route", func(t *testing.T) {
		g.do(http.MethodPost, "/api/auth/login", spoofed)
		got := g.auth.calls[len(g.auth.calls)-1].Header
		for h := range spoofed {
			if v := got.Get(h); v != "" {
				t.Errorf("%s = %q reached the auth service, want it stripped", h, v)
			}
		}
	})

	t.Run("authenticated route uses token claims", func(t *testing.T) {
		headers := map[string]string{"Authorization": "Bearer " + g.token(t, 42, "operator")}
		for k, v := range spoofed {
			headers[k] = v
		}
		rec := g.do(http.MethodGet, "/api/cities/list", headers)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		got := g.city.calls[len(g.city.calls)-1].Header
		if got.Get("X-User-ID") != "42" || got.Get("X-User-Role") != "operator" || got.Get("X-User-Email") != "operator@test.local" {
			t.Fatalf("identity headers = id %q role %q email %q, want the token's claims",
				got.Get("X-User-ID"), got.Get("X-User-Role"), got.Get("X-User-Email"))
		}
	})
}

func TestUserManagementRequiresAdminToken(t *testing.T) {
	cases := []struct {
		name    string
		headers func(g *testGateway) map[string]string
		want    int
	}{
		{"no token", func(g *testGateway) map[string]string { return nil }, http.StatusUnauthorized},
		{"viewer token", func(g *testGateway) map[string]string {
			return map[string]string{"Authorization": "Bearer " + g.token(t, 7, "viewer")}
		}, http.StatusForbidden},
		{"viewer token with spoofed admin header", func(g *testGateway) map[string]string {
			return map[string]string{"Authorization": "Bearer " + g.token(t, 7, "viewer"), "X-User-Role": "admin"}
		}, http.StatusForbidden},
		{"operator token", func(g *testGateway) map[string]string {
			return map[string]string{"Authorization": "Bearer " + g.token(t, 8, "operator")}
		}, http.StatusForbidden},
		{"admin token", func(g *testGateway) map[string]string {
			return map[string]string{"Authorization": "Bearer " + g.token(t, 1, "admin")}
		}, http.StatusOK},
	}
	for _, tc := range cases {
		for _, rq := range []struct{ method, path, upstreamPath string }{
			{http.MethodGet, "/api/users", "/users"},
			{http.MethodPatch, "/api/users/2/role", "/users/2/role"},
		} {
			t.Run(tc.name+" "+rq.method+" "+rq.path, func(t *testing.T) {
				g := newTestGateway(t)
				rec := g.do(rq.method, rq.path, tc.headers(g))
				if rec.Code != tc.want {
					t.Fatalf("status = %d, want %d", rec.Code, tc.want)
				}
				if tc.want != http.StatusOK {
					if len(g.auth.calls) != 0 {
						t.Fatalf("auth service was called: %v", paths(g.auth.calls))
					}
					return
				}
				if len(g.auth.calls) != 1 || g.auth.calls[0].URL.Path != rq.upstreamPath {
					t.Fatalf("auth service calls = %v, want one call to %s", paths(g.auth.calls), rq.upstreamPath)
				}
				if role := g.auth.calls[0].Header.Get("X-User-Role"); role != "admin" {
					t.Fatalf("X-User-Role = %q, want admin", role)
				}
			})
		}
	}
}

func TestProtectedRoutesRequireToken(t *testing.T) {
	for _, path := range []string{"/api/cities/list", "/api/simulation/jobs/abc"} {
		t.Run(path, func(t *testing.T) {
			g := newTestGateway(t)
			if rec := g.do(http.MethodGet, path, nil); rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", rec.Code)
			}
			if len(g.city.calls)+len(g.sim.calls) != 0 {
				t.Fatal("upstream was called without a token")
			}
		})
	}
}

func TestViewersAreReadOnly(t *testing.T) {
	g := newTestGateway(t)
	viewer := map[string]string{"Authorization": "Bearer " + g.token(t, 7, "viewer")}

	if rec := g.do(http.MethodGet, "/api/simulation/jobs/abc", viewer); rec.Code != http.StatusOK {
		t.Fatalf("viewer GET status = %d, want 200", rec.Code)
	}
	if rec := g.do(http.MethodPost, "/api/simulation/jobs/simulate", viewer); rec.Code != http.StatusForbidden {
		t.Fatalf("viewer POST status = %d, want 403", rec.Code)
	}
	if len(g.sim.calls) != 1 {
		t.Fatalf("simulation service calls = %d, want only the GET", len(g.sim.calls))
	}
}

func paths(calls []*http.Request) []string {
	out := make([]string, 0, len(calls))
	for _, c := range calls {
		out = append(out, c.Method+" "+c.URL.Path)
	}
	return out
}
