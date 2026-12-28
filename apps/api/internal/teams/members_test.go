package teams

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

type request struct {
	viewer  access.Viewer
	handler http.HandlerFunc
	path    map[string]string
	body    string
}

func send(req request) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(req.body))
	for name, value := range req.path {
		r.SetPathValue(name, value)
	}
	response := httptest.NewRecorder()
	req.handler(response, r.WithContext(access.WithViewer(r.Context(), req.viewer)))
	return response
}

func decode[T any](t *testing.T, response *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(response.Body.Bytes(), &value); err != nil {
		t.Fatalf("%d %s: %v", response.Code, response.Body, err)
	}
	return value
}

func roleOf(t *testing.T, pool *pgxpool.Pool, teamID string, steamID int64) access.Role {
	t.Helper()
	var role *access.Role
	if err := pool.QueryRow(context.Background(), "SELECT role FROM team_members WHERE team_id = $1::bigint AND steamid = $2", teamID, steamID).Scan(&role); err != nil {
		t.Fatal(err)
	}
	if role == nil {
		return ""
	}
	return *role
}

func TestTeamLifeWithoutAdministrator(t *testing.T) {
	pool := testdb.New(t)
	captain, friend := access.Viewer{SteamID: 1}, access.Viewer{SteamID: 2}

	create := func(viewer access.Viewer, open bool, body string) *httptest.ResponseRecorder {
		return send(request{viewer: viewer, handler: NewCreateHandler(pool, open), body: body})
	}
	if code := create(captain, false, `{"name":"Us"}`).Code; code != http.StatusForbidden {
		t.Fatalf("expected team creation to be closed, got %d", code)
	}
	team := decode[Team](t, create(captain, true, `{"name":"Us","members":["1","2","3"]}`))
	if roleOf(t, pool, team.ID, 1) != access.Captain || roleOf(t, pool, team.ID, 2) != "" {
		t.Fatal("only the creator should be able to open the team")
	}
	if code := create(captain, true, `{"name":"Us"}`).Code; code != http.StatusConflict {
		t.Fatalf("expected a name conflict, got %d", code)
	}

	invite := func(viewer access.Viewer, role string) *httptest.ResponseRecorder {
		return send(request{viewer: viewer, handler: NewInviteHandler(pool), path: map[string]string{"id": team.ID}, body: `{"role":"` + role + `"}`})
	}
	join := func(viewer access.Viewer, token string) *httptest.ResponseRecorder {
		return send(request{viewer: viewer, handler: NewJoinHandler(pool), path: map[string]string{"token": token}})
	}
	coachLink := decode[Invite](t, invite(captain, "coach"))
	if joined := decode[JoinedTeam](t, join(friend, coachLink.Token)); joined.Role != access.Coach || joined.Name != "Us" {
		t.Fatalf("unexpected team %+v", joined)
	}
	if code := invite(friend, "captain").Code; code != http.StatusForbidden {
		t.Fatalf("a coach must not invite captains, got %d", code)
	}
	if code := join(friend, "guess").Code; code != http.StatusNotFound {
		t.Fatalf("expected an unknown invitation, got %d", code)
	}
	if joined := decode[JoinedTeam](t, join(captain, coachLink.Token)); joined.Role != access.Captain {
		t.Fatalf("an invitation must not lower a role, got %+v", joined)
	}
	if _, err := pool.Exec(context.Background(), "UPDATE team_invites SET expires_at = now()"); err != nil {
		t.Fatal(err)
	}
	if code := join(access.Viewer{SteamID: 9}, coachLink.Token).Code; code != http.StatusNotFound {
		t.Fatalf("expected an expired invitation, got %d", code)
	}

	// Opponents are private to the team, whoever plays in them.
	them := decode[Team](t, create(friend, false, `{"name":"Them","members":["7"],"ownerTeamId":"`+team.ID+`"}`))
	names := func(viewer access.Viewer) string {
		list := decode[[]Team](t, send(request{viewer: viewer, handler: NewListHandler(pool)}))
		result := []string{}
		for _, item := range list {
			result = append(result, item.Name)
		}
		return strings.Join(result, ",")
	}
	if got := names(captain); got != "Them,Us" {
		t.Fatalf("unexpected teams %q", got)
	}
	if got := names(access.Viewer{SteamID: 7}); got != "" {
		t.Fatalf("an opponent must see nothing, got %q", got)
	}
	response := send(request{viewer: captain, handler: NewInviteHandler(pool), path: map[string]string{"id": them.ID}, body: `{"role":"player"}`})
	if response.Code != http.StatusBadRequest {
		t.Fatalf("nobody can join an opponent, got %d", response.Code)
	}

	// Changing the roster keeps the people who can open the team.
	send(request{viewer: captain, handler: NewUpdateHandler(pool), path: map[string]string{"id": team.ID}, body: `{"name":"Us","members":["1","4"]}`})
	members := decode[[]Member](t, send(request{viewer: captain, handler: NewMembersHandler(pool), path: map[string]string{"id": team.ID}}))
	ids := []string{}
	for _, item := range members {
		ids = append(ids, item.PlayerID)
	}
	if got := strings.Join(ids, ","); got != "1,2,4" {
		t.Fatalf("unexpected members %q", got)
	}
}

func TestRolesAreProtected(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO teams (id, name) VALUES (1, 'Us');
		INSERT INTO team_members (team_id, steamid, role) VALUES (1, 1, 'captain'), (1, 2, 'coach'), (1, 3, 'player'), (1, 4, NULL)`); err != nil {
		t.Fatal(err)
	}
	change := func(who int64, target, role string) int {
		req := request{viewer: access.Viewer{SteamID: who}, handler: NewLeaveHandler(pool), path: map[string]string{"id": "1", "playerId": target}}
		if role != "" {
			req.handler, req.body = NewSetRoleHandler(pool), `{"role":"`+role+`"}`
		}
		return send(req).Code
	}
	for _, step := range []struct {
		name         string
		who          int64
		target, role string
		want         int
	}{
		{"a player cannot remove someone", 3, "2", "", http.StatusForbidden},
		{"a coach cannot remove a captain", 2, "1", "", http.StatusForbidden},
		{"a coach cannot make a captain", 2, "3", "captain", http.StatusForbidden},
		{"the last captain cannot leave", 1, "1", "", http.StatusConflict},
		{"the last captain cannot step down", 1, "1", "player", http.StatusConflict},
		{"a role needs an invitation first", 1, "4", "player", http.StatusNotFound},
		{"a coach manages players", 2, "3", "coach", http.StatusNoContent},
		{"a captain names another", 1, "2", "captain", http.StatusNoContent},
		{"then can leave", 1, "1", "", http.StatusNoContent},
		{"a player can leave", 3, "3", "", http.StatusNoContent},
	} {
		if got := change(step.who, step.target, step.role); got != step.want {
			t.Fatalf("%s: expected %d, got %d", step.name, step.want, got)
		}
	}
	if roleOf(t, pool, "1", 1) != "" {
		t.Fatal("someone who left must stay in the roster without access")
	}
}
