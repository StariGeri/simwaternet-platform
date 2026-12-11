package city

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestRefusalReadsTheReasonOfTheSimulationService(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{"a reason", `{"detail": "A city with this name already exists"}`, "A city with this name already exists"},
		{
			"an invalid field",
			`{"detail": [{"loc": ["body", "width"], "msg": "Input should be less than or equal to 3000"}]}`,
			"width: Input should be less than or equal to 3000",
		},
		{
			"several invalid fields",
			`{"detail": [{"loc": ["body", "width"], "msg": "too small"}, {"loc": ["body", "template"], "msg": "unknown"}]}`,
			"width: too small; template: unknown",
		},
		{"no reason", `{}`, "the request was refused"},
		{"not JSON", `<html>`, "the request was refused"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := refusal(http.StatusConflict, []byte(c.body))
			if got.Status != http.StatusConflict || got.Message != c.want {
				t.Errorf("refusal() = %d %q, want %d %q", got.Status, got.Message, http.StatusConflict, c.want)
			}
		})
	}
}

func TestAnAcceptedGenerationIsAnsweredWithTheWholeJob(t *testing.T) {
	// the simulation service's answer, as it describes a job everywhere else
	answer := `{"job_id": "94458e91-ce83-4a8b-9e45-71b91eb34db3", "status": "queued", "type": "generate",
		"city_id": null, "created_at": "2026-12-08T21:11:44.329632Z", "started_at": null, "completed_at": null,
		"params": {"name": "Riverside", "template": "historic", "seed": 7, "width": 1500, "height": 1500},
		"hours_done": null, "hours_total": null}`
	simulation := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/jobs/generate" || r.Header.Get("X-User-ID") != "42" {
			t.Errorf("unexpected request %s %s for user %q", r.Method, r.URL.Path, r.Header.Get("X-User-ID"))
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(answer))
	}))
	defer simulation.Close()

	job, err := NewService(nil, simulation.URL).GenerateCity(42, "operator", GenerateRequest{Name: "Riverside"})
	if err != nil {
		t.Fatalf("GenerateCity() error = %v", err)
	}
	got, err := json.Marshal(job)
	if err != nil {
		t.Fatal(err)
	}
	var gotFields, wantFields map[string]any
	_ = json.Unmarshal(got, &gotFields)
	_ = json.Unmarshal([]byte(answer), &wantFields)
	// the time is written back in Go's own format, which is the same moment
	gotFields["created_at"], wantFields["created_at"] = nil, nil
	if !reflect.DeepEqual(gotFields, wantFields) {
		t.Errorf("GenerateCity() answered\n%s\nwant the simulation service's answer\n%s", got, answer)
	}
}
