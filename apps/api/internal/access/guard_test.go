package access_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/auth"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

const (
	captain    = "1"
	member     = "2"
	rosterOnly = "3"
	opponent   = "4"
	stranger   = "5"
	public     = "6"
)

// seed creates team 1 (captain, member, rosterOnly), which follows team 2
// (opponent), and team 3 (stranger). Demo 1 belongs to team 1, demo 2 to team
// 3 and demo 3 to nobody. The opponent and the public player are in all.
func seed(t *testing.T) *pgxpool.Pool {
	pool := testdb.New(t)
	_, err := pool.Exec(context.Background(), `
		INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Us', NULL), (2, 'Them', 1), (3, 'Others', NULL);
		INSERT INTO team_members (team_id, steamid, role) VALUES (1, 1, 'captain'), (1, 2, 'player'), (1, 3, NULL), (2, 4, NULL), (3, 5, 'captain');
		INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, winner, players, kills)
			SELECT id, 'b', id::text, 13, 7, 'T', '[]', '[]' FROM generate_series(1, 3) id;
		INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 3);
		INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr)
			SELECT demo, player, 1, 1, 1, 1, 1 FROM generate_series(1, 3) demo, unnest(ARRAY[4, 6]) player;
		INSERT INTO player_settings (steamid, profile_public) VALUES (6, true);`)
	if err != nil {
		t.Fatal(err)
	}
	return pool
}

func TestGuard(t *testing.T) {
	secret := []byte("a-secret-of-at-least-32-characters")
	pool := seed(t)
	guard := access.Guard{Pool: pool}
	ok := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }
	mux := http.NewServeMux()
	mux.Handle("GET /teams/{id}", guard.ReadTeam(ok))
	mux.Handle("PUT /teams/{id}", guard.ManageTeam(ok))
	mux.Handle("GET /demos/{id}", guard.ReadDemo(ok))
	mux.Handle("PUT /demos/{id}", guard.ManageDemo(ok))
	mux.Handle("GET /players/{id}", guard.ReadPlayer(ok))
	handler := access.Identify(secret)(mux)

	const (
		yes       = http.StatusOK
		signIn    = http.StatusUnauthorized
		forbidden = http.StatusForbidden
		missing   = http.StatusNotFound
	)
	cases := []struct {
		request string
		want    map[string]int
	}{
		{"GET /teams/1", map[string]int{"": signIn, "admin": yes, captain: yes, member: yes, rosterOnly: missing, opponent: missing, stranger: missing}},
		{"PUT /teams/1", map[string]int{"": signIn, "admin": yes, captain: yes, member: forbidden, rosterOnly: missing, stranger: missing}},
		// The players of an opponent do not see what is written about them.
		{"GET /teams/2", map[string]int{"admin": yes, captain: yes, member: yes, opponent: missing, stranger: missing}},
		{"PUT /teams/2", map[string]int{"admin": yes, captain: yes, member: forbidden, opponent: missing}},
		{"GET /teams/9", map[string]int{"admin": missing, captain: missing}},
		{"GET /demos/1", map[string]int{"": signIn, "admin": yes, captain: yes, member: yes, rosterOnly: missing, opponent: missing, stranger: missing}},
		{"PUT /demos/1", map[string]int{"": signIn, "admin": yes, captain: yes, member: forbidden, opponent: missing, stranger: missing}},
		{"GET /demos/2", map[string]int{captain: missing, stranger: yes}},
		{"GET /demos/3", map[string]int{"admin": yes, captain: missing, stranger: missing}},
		{"GET /players/4", map[string]int{"": forbidden, "admin": yes, captain: yes, member: yes, rosterOnly: forbidden, opponent: yes, stranger: yes}},
		{"GET /players/6", map[string]int{"": yes, rosterOnly: yes}},
		{"GET /players/1", map[string]int{"": forbidden, captain: yes, stranger: forbidden}},
	}
	for _, tc := range cases {
		for who, want := range tc.want {
			t.Run(tc.request+" as "+who, func(t *testing.T) {
				var token string
				var err error
				switch who {
				case "":
				case "admin":
					token, err = auth.NewAdminToken(secret, "admin", time.Hour)
				default:
					token, err = auth.NewSteamToken(secret, who, time.Hour)
				}
				if err != nil {
					t.Fatal(err)
				}
				req := httptest.NewRequest(tc.request[:3], tc.request[4:], nil)
				req.Header.Set("Authorization", "Bearer "+token)
				response := httptest.NewRecorder()
				handler.ServeHTTP(response, req)
				if response.Code != want {
					t.Fatalf("expected %d, got %d: %s", want, response.Code, response.Body)
				}
			})
		}
	}
}

func TestPlayerDemoFilter(t *testing.T) {
	pool := seed(t)
	filterFor := func(viewer access.Viewer, player string) (filter *int64) {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.SetPathValue("id", player)
		req = req.WithContext(access.WithViewer(req.Context(), viewer))
		access.Guard{Pool: pool}.ReadPlayer(func(_ http.ResponseWriter, r *http.Request) {
			filter = access.PlayerDemoFilter(r.Context())
		}).ServeHTTP(httptest.NewRecorder(), req)
		return filter
	}

	if filter := filterFor(access.Viewer{SteamID: 1}, opponent); filter == nil || *filter != 1 {
		t.Fatalf("a team must only use the demos it can see, got %v", filter)
	}
	for name, filter := range map[string]*int64{
		"administrator":  filterFor(access.Viewer{Admin: true}, opponent),
		"player":         filterFor(access.Viewer{SteamID: 4}, opponent),
		"public profile": filterFor(access.Viewer{SteamID: 1}, public),
	} {
		if filter != nil {
			t.Fatalf("%s: expected every demo, got %d", name, *filter)
		}
	}
}

func TestExampleTeam(t *testing.T) {
	ctx := context.Background()
	pool := seed(t)
	if _, err := pool.Exec(ctx, "UPDATE teams SET example = true WHERE id = 1"); err != nil {
		t.Fatal(err)
	}
	guard := access.Guard{Pool: pool}
	ok := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }
	mux := http.NewServeMux()
	mux.Handle("GET /teams/{id}", guard.ReadTeam(ok))
	mux.Handle("POST /teams/{id}/notes", guard.ReadTeam(ok))
	mux.Handle("PUT /teams/{id}", guard.ManageTeam(ok))
	mux.Handle("GET /demos/{id}", guard.ReadDemo(ok))
	mux.Handle("PUT /demos/{id}", guard.ManageDemo(ok))
	mux.Handle("GET /players/{id}", guard.ReadPlayer(ok))

	for _, tc := range []struct {
		steamID int64
		request string
		want    int
	}{
		{99, "GET /teams/1", http.StatusOK},
		{99, "GET /teams/2", http.StatusOK},
		{99, "GET /teams/3", http.StatusNotFound},
		{99, "POST /teams/1/notes", http.StatusForbidden},
		{99, "PUT /teams/1", http.StatusForbidden},
		{99, "GET /demos/1", http.StatusOK},
		{99, "GET /demos/2", http.StatusNotFound},
		{99, "PUT /demos/1", http.StatusForbidden},
		{99, "GET /players/4", http.StatusOK},
		{99, "GET /players/5", http.StatusForbidden},
		// Its members keep what they can do.
		{2, "POST /teams/1/notes", http.StatusOK},
		{1, "PUT /teams/1", http.StatusOK},
		// Nothing changes for someone who is not signed in.
		{0, "GET /teams/1", http.StatusUnauthorized},
	} {
		method, path, _ := strings.Cut(tc.request, " ")
		request := httptest.NewRequest(method, path, nil)
		request = request.WithContext(access.WithViewer(ctx, access.Viewer{SteamID: tc.steamID}))
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != tc.want {
			t.Errorf("%s as %d: expected %d, got %d", tc.request, tc.steamID, tc.want, response.Code)
		}
	}

	var own bool
	if err := pool.QueryRow(ctx, "SELECT has_demo_access(1, 99)").Scan(&own); err != nil || own {
		t.Errorf("a demo of the example is not one of the visitor: %v %v", own, err)
	}
}
