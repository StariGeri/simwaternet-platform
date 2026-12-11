package city

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestABadRequestIsAnsweredWithItsReasonAlone(t *testing.T) {
	cases := []struct {
		err  error
		want string
	}{
		{fmt.Errorf("%w: no account has the email address a@b.test", ErrBadRequest), "no account has the email address a@b.test"},
		{ErrBadRequest, "bad request"},
	}
	for _, c := range cases {
		recorder := httptest.NewRecorder()
		handleServiceError(recorder, c.err)

		if recorder.Code != http.StatusBadRequest {
			t.Errorf("%v: status %d, want %d", c.err, recorder.Code, http.StatusBadRequest)
		}
		var body map[string]string
		if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
			t.Fatalf("%v: the answer is not JSON: %v", c.err, err)
		}
		if body["error"] != c.want {
			t.Errorf("%v: error %q, want %q", c.err, body["error"], c.want)
		}
	}
}
