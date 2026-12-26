package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSecurityHeadersSetsExpectedHeadersAndCallsNext(t *testing.T) {
	called := false
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusOK)
	})

	handler := SecurityHeaders(inner)
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, req)

	if !called {
		t.Fatalf("expected inner handler to be called")
	}

	cases := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options":        "DENY",
		"Referrer-Policy":        "no-referrer",
	}
	for header, want := range cases {
		if got := recorder.Header().Get(header); got != want {
			t.Fatalf("header %s: got %q, want %q", header, got, want)
		}
	}
}
