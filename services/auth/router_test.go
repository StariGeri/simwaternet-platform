package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// handlerSpy records which handler a request was routed to.
type handlerSpy struct {
	called string
}

func (s *handlerSpy) mark(name string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s.called = name
		w.WriteHeader(http.StatusOK)
	}
}

func (s *handlerSpy) Register(w http.ResponseWriter, r *http.Request)   { s.mark("Register")(w, r) }
func (s *handlerSpy) Login(w http.ResponseWriter, r *http.Request)      { s.mark("Login")(w, r) }
func (s *handlerSpy) Refresh(w http.ResponseWriter, r *http.Request)    { s.mark("Refresh")(w, r) }
func (s *handlerSpy) Logout(w http.ResponseWriter, r *http.Request)     { s.mark("Logout")(w, r) }
func (s *handlerSpy) Validate(w http.ResponseWriter, r *http.Request)   { s.mark("Validate")(w, r) }
func (s *handlerSpy) ListUsers(w http.ResponseWriter, r *http.Request)  { s.mark("ListUsers")(w, r) }
func (s *handlerSpy) ChangeRole(w http.ResponseWriter, r *http.Request) { s.mark("ChangeRole")(w, r) }

func TestUserManagementRequiresAdminRole(t *testing.T) {
	routes := []struct{ method, path, handler string }{
		{http.MethodGet, "/users", "ListUsers"},
		{http.MethodPatch, "/users/2/role", "ChangeRole"},
	}
	roles := []struct {
		role string
		want int
	}{
		{"", http.StatusForbidden},
		{"viewer", http.StatusForbidden},
		{"operator", http.StatusForbidden},
		{"admin", http.StatusOK},
	}

	for _, rt := range routes {
		for _, rl := range roles {
			t.Run(rt.method+" "+rt.path+" role="+rl.role, func(t *testing.T) {
				spy := &handlerSpy{}
				req := httptest.NewRequest(rt.method, rt.path, nil)
				// A caller id alone must never be enough to manage users.
				req.Header.Set("X-User-ID", "1")
				if rl.role != "" {
					req.Header.Set("X-User-Role", rl.role)
				}
				rec := httptest.NewRecorder()
				newRouter(spy).ServeHTTP(rec, req)

				if rec.Code != rl.want {
					t.Fatalf("status = %d, want %d", rec.Code, rl.want)
				}
				wantHandler := ""
				if rl.want == http.StatusOK {
					wantHandler = rt.handler
				}
				if spy.called != wantHandler {
					t.Fatalf("handler called = %q, want %q", spy.called, wantHandler)
				}
			})
		}
	}
}

func TestPublicEndpointsNeedNoIdentity(t *testing.T) {
	routes := []struct{ method, path, handler string }{
		{http.MethodPost, "/register", "Register"},
		{http.MethodPost, "/login", "Login"},
		{http.MethodPost, "/refresh", "Refresh"},
		{http.MethodPost, "/logout", "Logout"},
		{http.MethodGet, "/validate", "Validate"},
	}
	for _, rt := range routes {
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			spy := &handlerSpy{}
			rec := httptest.NewRecorder()
			newRouter(spy).ServeHTTP(rec, httptest.NewRequest(rt.method, rt.path, nil))
			if rec.Code != http.StatusOK || spy.called != rt.handler {
				t.Fatalf("status = %d, handler = %q, want 200 and %q", rec.Code, spy.called, rt.handler)
			}
		})
	}
}
