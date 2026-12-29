package upload

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestTokens(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `INSERT INTO teams (id, name) VALUES (1, 'Home'), (2, 'Others');
		INSERT INTO seasons (id, team_id, competition, starts_on, ends_on) VALUES
			(1, 1, 'League', '2026-01-01', '2026-06-30'), (2, 1, 'Cup', '2026-03-10', '2026-03-12'), (3, 2, 'Other', '2026-03-10', '2026-03-10')`); err != nil {
		t.Fatal(err)
	}
	parts := Parts{Handler: NewHandler(nil, &fakeSQSPublisher{}, Store{Pool: pool}, teamRole, "demos", "queue"), Pool: pool, Store: &fakeParts{}}
	mux := http.NewServeMux()
	mux.Handle("POST /uploads", parts.Sender(parts.Start))
	mux.Handle("GET /uploads/destination", parts.Sender(parts.Destination))
	mux.Handle("GET /uploads/{id}", parts.Sender(parts.Get))
	mux.HandleFunc("GET /account/upload-tokens", parts.ListTokens)
	mux.HandleFunc("POST /account/upload-tokens", parts.CreateToken)
	mux.HandleFunc("DELETE /account/upload-tokens/{id}", parts.DeleteToken)
	call := func(method, path, body, token string, steamID int64) (int, string) {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request.WithContext(access.WithViewer(ctx, access.Viewer{SteamID: steamID})))
		return recorder.Code, recorder.Body.String()
	}

	for body, want := range map[string]int{
		`{"name":" ","teamId":"1","matchType":"official"}`:   http.StatusBadRequest,
		`{"name":"PC","teamId":"","matchType":"official"}`:   http.StatusBadRequest,
		`{"name":"PC","teamId":"1","matchType":"friendly"}`:  http.StatusBadRequest,
		`{"name":"PC","teamId":"2","matchType":"official"}`:  http.StatusForbidden,
		`{"name":"PC","teamId":"99","matchType":"official"}`: http.StatusForbidden,
	} {
		if code, answer := call("POST", "/account/upload-tokens", body, "", 10); code != want {
			t.Errorf("%s: got %d %s, want %d", body, code, answer, want)
		}
	}
	code, answer := call("POST", "/account/upload-tokens", `{"name":"Game PC","teamId":"1","matchType":"official"}`, "", 10)
	var created struct{ Token string }
	if err := json.Unmarshal([]byte(answer), &created); err != nil || code != http.StatusCreated || !strings.HasPrefix(created.Token, tokenPrefix) {
		t.Fatalf("got %d %s", code, answer)
	}
	if code, answer := call("GET", "/uploads/destination", "", created.Token, 0); code != http.StatusOK || !strings.Contains(answer, `"teamName":"Home"`) {
		t.Errorf("got %d %s, want the team of the token", code, answer)
	}

	// The team, type and season come from the token, not from the program.
	code, answer = call("POST", "/uploads", `{"fileName":"a.dem","size":10,"playedAt":"2026-03-10T23:30:00+02:00","matchType":"scrim","teamId":"2"}`, created.Token, 0)
	if code != http.StatusCreated {
		t.Fatalf("got %d %s", code, answer)
	}
	var steamID, teamID int64
	var matchType, seasonID string
	if err := pool.QueryRow(ctx, "SELECT steamid, team_id, match_type, season_id FROM part_uploads").Scan(&steamID, &teamID, &matchType, &seasonID); err != nil {
		t.Fatal(err)
	}
	if steamID != 10 || teamID != 1 || matchType != "official" || seasonID != "2" {
		t.Errorf("got the demo of %d for team %d as %s in season %q", steamID, teamID, matchType, seasonID)
	}

	if _, answer := call("GET", "/account/upload-tokens", "", "", 11); strings.TrimSpace(answer) != "[]" {
		t.Errorf("someone else sees %s", answer)
	}
	_, answer = call("GET", "/account/upload-tokens", "", "", 10)
	var listed []Token
	if err := json.Unmarshal([]byte(answer), &listed); err != nil || len(listed) != 1 || listed[0].LastUsedAt == nil || strings.Contains(answer, created.Token) {
		t.Fatalf("got %s, want one token, used, without its value", answer)
	}
	if code, _ := call("DELETE", "/account/upload-tokens/"+listed[0].ID, "", "", 11); code != http.StatusNotFound {
		t.Errorf("someone else got %d when revoking", code)
	}
	if code, _ := call("DELETE", "/account/upload-tokens/"+listed[0].ID, "", "", 10); code != http.StatusNoContent {
		t.Errorf("got %d when revoking", code)
	}
	for _, token := range []string{created.Token, ""} {
		if code, _ := call("GET", "/uploads/destination", "", token, 0); code != http.StatusUnauthorized {
			t.Errorf("got %d with the token %q", code, token)
		}
	}

	for range maxTokens {
		if code, answer := call("POST", "/account/upload-tokens", `{"name":"PC","teamId":"1","matchType":"scrim"}`, "", 10); code != http.StatusCreated {
			t.Fatalf("got %d %s", code, answer)
		}
	}
	if code, _ := call("POST", "/account/upload-tokens", `{"name":"PC","teamId":"1","matchType":"scrim"}`, "", 10); code != http.StatusConflict {
		t.Errorf("got %d for one token too many", code)
	}
}
