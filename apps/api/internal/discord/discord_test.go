package discord

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

var token = strings.Repeat("aB3_-", 13)

func TestParseWebhook(t *testing.T) {
	want := "https://discord.com/api/webhooks/123456789012345678/" + token
	for _, raw := range []string{want, " " + want + "/ ", "https://ptb.discord.com/api/v10/webhooks/123456789012345678/" + token + "?thread_id=1"} {
		if got, err := parseWebhook(raw); err != nil || got != want {
			t.Errorf("%q: got %q, %v", raw, got, err)
		}
	}
	for _, raw := range []string{
		"", "http://discord.com/api/webhooks/123456789012345678/" + token,
		"https://discord.com.example.com/api/webhooks/123456789012345678/" + token,
		"https://discord.com@example.com/api/webhooks/123456789012345678/" + token,
		"https://discord.com:8443/api/webhooks/123456789012345678/" + token,
		"https://127.0.0.1/api/webhooks/123456789012345678/" + token,
		"https://discord.com/api/webhooks/../users/" + token,
		"https://discord.com/api/webhooks/123456789012345678/short",
	} {
		if got, err := parseWebhook(raw); err == nil {
			t.Errorf("%q should be refused, got %q", raw, got)
		}
	}
}

func TestPlain(t *testing.T) {
	for _, name := range []string{"@everyone", "**bold**", "[text](https://example.com)", "<@123>"} {
		got := plain(name)
		if strings.Contains(got, "@e") || strings.Contains(got, "**") || strings.Contains(got, "https://") || got == name {
			t.Errorf("%q is written %q", name, got)
		}
	}
}

// channelStub answers in place of Discord.
type channelStub struct {
	status int
	err    error
	texts  []string
}

func (c *channelStub) RoundTrip(r *http.Request) (*http.Response, error) {
	if c.err != nil {
		return nil, c.err
	}
	var body struct {
		Content string `json:"content"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		return nil, err
	}
	if c.status < 300 {
		c.texts = append(c.texts, body.Content)
	}
	return &http.Response{StatusCode: c.status, Body: io.NopCloser(strings.NewReader("")), Header: http.Header{}}, nil
}

const seed = `
INSERT INTO teams (id, name) VALUES (1, 'Home'), (3, 'Strangers');
INSERT INTO teams (id, name, owner_team_id) VALUES (2, 'Rivals', 1);
INSERT INTO team_members (team_id, steamid, role) VALUES (1, 10, 'captain'), (1, 11, 'coach'), (3, 30, 'captain');
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name)
	SELECT n, 'b', 'k' || n, 0, 0, '[]', '[]', 'de_dust2' FROM generate_series(1, 4) n;
INSERT INTO demo_teams (demo_id, team_id, team_number) VALUES (1, 1, 2), (1, 2, 3), (2, 2, 2), (4, 1, 2);
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 1), (3, 1), (4, 3);
INSERT INTO demo_rounds (demo_id, round, winner, end_reason, duration_seconds, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT 1, n, CASE WHEN n <= 8 THEN 'attack' ELSE 'defense' END, 'elimination', 60, 2, 20000, 0, 'full', 20000, 0, 'full' FROM generate_series(1, 10) n;
INSERT INTO review_notes (team_id, demo_id, round, seconds, text) VALUES (1, 1, 1, 10, 'secret plan'), (1, 1, 2, 10, 'other');
`

func TestMessages(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(seed)
	exec("INSERT INTO team_discord (team_id, webhook_url, since) VALUES (1, 'https://discord.com/api/webhooks/1/secret', now() - interval '30 days')")
	now := time.Now()
	exec("INSERT INTO team_matches (team_id, opponent_id, scheduled_at, format, veto_order, starts_veto) VALUES (1, 2, $1, 'BO3', 'alternate', true), (1, 2, $2, 'BO1', 'alternate', true)",
		now.Add(20*time.Hour), now.Add(80*time.Hour))
	exec("UPDATE team_discord SET notes = false")

	stub := &channelStub{err: errors.New("no route")}
	worker := &Worker{pool: pool, sender: sender{&http.Client{Transport: stub}}, webURL: "https://site.test", now: func() time.Time { return now }}

	// A failure is reported without the address, and tried again later only.
	err := worker.look(ctx)
	if err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatalf("got %v, want a failure that does not tell the address", err)
	}
	stub.err, stub.status = nil, http.StatusNoContent
	if err := worker.look(ctx); err != nil {
		t.Fatal(err)
	}
	first := len(stub.texts)
	now = now.Add(retryAfter + time.Second)
	for range 2 {
		if err := worker.look(ctx); err != nil {
			t.Fatal(err)
		}
	}
	all := strings.Join(stub.texts, "\n---\n")
	if first != 2 || len(stub.texts) != 3 {
		t.Fatalf("got %d then %d messages, want 2 then 3:\n%s", first, len(stub.texts), all)
	}
	for _, want := range []string{
		"**Home 8 - 2 Rivals** on Dust2", "Attack: 8 of 10 rounds won", "https://site.test/demos/1",
		"A demo of **Rivals** on Dust2 is ready", "Next match: **Rivals**", "2 notes still to review",
	} {
		if !strings.Contains(all, want) {
			t.Errorf("%q is missing in:\n%s", want, all)
		}
	}
	// Demo 3 is of nobody known, and the team has no access to demo 4.
	for _, hidden := range []string{"secret plan", "demos/3", "demos/4"} {
		if strings.Contains(all, hidden) {
			t.Errorf("%q should not be sent:\n%s", hidden, all)
		}
	}

	// The notes are counted on Monday.
	exec("UPDATE team_discord SET demos = false, matches = false, notes = true, since = '2026-01-01'")
	for _, step := range []struct {
		at   time.Time
		want int
	}{
		{time.Date(2026, 3, 1, 18, 0, 0, 0, time.UTC), 0},
		{time.Date(2026, 3, 2, 16, 0, 0, 0, time.UTC), 0},
		{time.Date(2026, 3, 2, 18, 0, 0, 0, time.UTC), 1},
		{time.Date(2026, 3, 3, 10, 0, 0, 0, time.UTC), 0},
		{time.Date(2026, 3, 9, 18, 0, 0, 0, time.UTC), 1},
	} {
		now, stub.texts = step.at, nil
		if err := worker.look(ctx); err != nil {
			t.Fatal(err)
		}
		if len(stub.texts) != step.want {
			t.Errorf("%s: got %q, want %d messages", step.at, stub.texts, step.want)
		}
	}

	// A webhook deleted on Discord is not called again.
	stub.status, now = http.StatusNotFound, time.Date(2026, 3, 16, 18, 0, 0, 0, time.UTC)
	if err := worker.look(ctx); !errors.Is(err, errRefused) {
		t.Fatalf("got %v, want the webhook refused", err)
	}
	now = now.Add(time.Hour)
	if err := worker.look(ctx); err != nil {
		t.Fatalf("a refused webhook was called again: %v", err)
	}
}

func TestSettings(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}
	stub := &channelStub{status: http.StatusNoContent}
	handler := Handler{pool, sender{&http.Client{Transport: stub}}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /teams/{id}/discord", handler.Captain(handler.Get))
	mux.HandleFunc("PUT /teams/{id}/discord", handler.Captain(handler.Save))
	mux.HandleFunc("DELETE /teams/{id}/discord", handler.Captain(handler.Delete))
	mux.HandleFunc("POST /teams/{id}/discord/test", handler.Captain(handler.Test))
	call := func(method, path, body string, steamID int64) (int, string) {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request.WithContext(access.WithViewer(request.Context(), access.Viewer{SteamID: steamID})))
		return recorder.Code, recorder.Body.String()
	}
	saved := fmt.Sprintf(`{"webhookUrl":"https://discord.com/api/webhooks/123456789012345678/%s","demos":true,"matches":false,"notes":true}`, token)
	for _, step := range []struct {
		name, method, path, body string
		viewer                   int64
		want                     int
	}{
		{"a coach", "GET", "/teams/1/discord", "", 11, http.StatusForbidden},
		{"a stranger", "GET", "/teams/1/discord", "", 30, http.StatusNotFound},
		{"an opponent", "GET", "/teams/2/discord", "", 10, http.StatusNotFound},
		{"nothing to test", "POST", "/teams/1/discord/test", "", 10, http.StatusBadRequest},
		{"no address", "PUT", "/teams/1/discord", `{"demos":true}`, 10, http.StatusBadRequest},
		{"another site", "PUT", "/teams/1/discord", `{"webhookUrl":"https://example.com/api/webhooks/1/a"}`, 10, http.StatusBadRequest},
		{"a webhook", "PUT", "/teams/1/discord", saved, 10, http.StatusNoContent},
		{"a test", "POST", "/teams/1/discord/test", "", 10, http.StatusNoContent},
		{"other messages", "PUT", "/teams/1/discord", `{"demos":true,"matches":true}`, 10, http.StatusNoContent},
	} {
		if code, body := call(step.method, step.path, step.body, step.viewer); code != step.want {
			t.Errorf("%s: got %d %s, want %d", step.name, code, body, step.want)
		}
	}
	if len(stub.texts) != 1 {
		t.Errorf("got %q, want the test message", stub.texts)
	}
	code, body := call("GET", "/teams/1/discord", "", 10)
	if code != http.StatusOK || strings.TrimSpace(body) != `{"configured":true,"refused":false,"demos":true,"matches":true,"notes":false}` {
		t.Errorf("got %d %s", code, body)
	}
	stub.status = http.StatusNotFound
	if code, body := call("POST", "/teams/1/discord/test", "", 10); code != http.StatusBadGateway || strings.Contains(body, token) {
		t.Errorf("got %d %s, want a refusal", code, body)
	}
	if _, body := call("GET", "/teams/1/discord", "", 10); !strings.Contains(body, `"refused":true`) {
		t.Errorf("got %s, want the webhook marked as refused", body)
	}
	if code, _ := call("DELETE", "/teams/1/discord", "", 10); code != http.StatusNoContent {
		t.Errorf("got %d when removing", code)
	}
}
