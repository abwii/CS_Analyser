package review

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func fighter(steamID int64) matchdata.Fighter {
	side := matchdata.T
	if steamID > 5 {
		side = matchdata.CT
	}
	return matchdata.Fighter{SteamID: steamID, Side: side, At: &matchdata.Point{}}
}

func kill(seconds float64, attacker, victim int64) matchdata.Kill {
	killer := fighter(attacker)
	return matchdata.Kill{Seconds: seconds, Attacker: &killer, Victim: fighter(victim)}
}

// Players 1 to 5 are T and win, 6 to 10 are CT.
func fullRound(kills ...matchdata.Kill) *matchdata.Round {
	round := &matchdata.Round{Number: 4, Side: matchdata.T, Won: true, Duration: 90, Kills: kills, Tracks: map[int64][]matchdata.Sample{}}
	for steamID := int64(1); steamID <= 10; steamID++ {
		round.Players = append(round.Players, matchdata.Player{SteamID: steamID, Side: fighter(steamID).Side})
	}
	return round
}

func ofKind(moments []Moment, kind string) []Moment {
	var found []Moment
	for _, moment := range moments {
		if moment.Kind == kind {
			found = append(found, moment)
		}
	}
	return found
}

func TestClutchAndLostAdvantage(t *testing.T) {
	// CT gets to 5 against 3, then to 3 against 1, and still loses.
	round := fullRound(kill(10, 6, 1), kill(12, 6, 2), kill(30, 3, 6), kill(32, 3, 7), kill(40, 8, 4), kill(50, 8, 5),
		kill(60, 3, 8), kill(65, 3, 9), kill(70, 3, 10))
	moments := findMoments(round)

	clutches := ofKind(moments, KindClutch)
	if len(clutches) != 1 || clutches[0].PlayerID != "3" || clutches[0].Against != 3 || clutches[0].Seconds != 50 || !clutches[0].Won {
		t.Errorf("unexpected clutches: %+v", clutches)
	}
	lost := ofKind(moments, KindLostAdvantage)
	if len(lost) != 1 || lost[0].Side != matchdata.CT || lost[0].Seconds != 12 || lost[0].Own != 5 || lost[0].Against != 3 {
		t.Errorf("unexpected lost advantages: %+v", lost)
	}
	for i := 1; i < len(moments); i++ {
		if moments[i].Seconds < moments[i-1].Seconds {
			t.Fatalf("moments are out of order: %+v", moments)
		}
	}
}

func TestUntradedDeathNeedsATeammateNearby(t *testing.T) {
	round := fullRound(kill(10, 6, 1))
	round.Tracks[2] = []matchdata.Sample{{Seconds: 10, Point: matchdata.Point{X: 400}}}
	untraded := ofKind(findMoments(round), KindUntradedDeath)
	if len(untraded) != 1 || untraded[0].PlayerID != "1" || untraded[0].OtherID != "2" {
		t.Fatalf("unexpected untraded deaths: %+v", untraded)
	}

	round.Tracks[2][0].X = 2000
	if untraded := ofKind(findMoments(round), KindUntradedDeath); len(untraded) != 0 {
		t.Errorf("nobody could have traded: %+v", untraded)
	}
	round.Tracks[2][0].X = 400
	round.Kills = append(round.Kills, kill(13, 2, 6))
	if untraded := ofKind(findMoments(round), KindUntradedDeath); len(untraded) != 0 {
		t.Errorf("the death was traded: %+v", untraded)
	}
}

func TestTeamflash(t *testing.T) {
	round := fullRound()
	round.Grenades = []matchdata.Grenade{{
		Kind: "flash", SteamID: 1, Side: matchdata.T, Landed: &matchdata.Sample{Seconds: 20},
		Blinds: []matchdata.Blind{{SteamID: 1, Seconds: 3}, {SteamID: 2, Seconds: 2.4}, {SteamID: 3, Seconds: 0.4}, {SteamID: 7, Seconds: 3, Enemy: true}},
	}}
	flashes := ofKind(findMoments(round), KindTeamflash)
	if len(flashes) != 1 || flashes[0].OtherID != "2" || flashes[0].BlindSeconds != 2.4 {
		t.Fatalf("unexpected teamflashes: %+v", flashes)
	}
}

const seed = `
INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Us', NULL), (2, 'Them', 1), (3, 'Others', NULL);
INSERT INTO team_members (team_id, steamid, role) VALUES (1, 11, 'captain'), (1, 12, 'player'), (1, 13, 'player'), (3, 31, 'captain');
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name) VALUES
	(1, 'b', 'ours', 13, 4, '[{"steamid": 12, "name": "twelve", "team_number": 2}]', '[]', 'de_nuke'),
	(2, 'b', 'other', 13, 4, '[]', '[]', 'de_nuke');
INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES (1, 12, 1, 1, 1, 1, 1);
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (1, 3), (2, 3);
INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT d, 1, 90, 0, 0, 'eco', 0, 0, 'eco' FROM generate_series(1, 2) d;`

var (
	captain  = access.Viewer{SteamID: 11}
	player   = access.Viewer{SteamID: 12}
	teammate = access.Viewer{SteamID: 13}
	stranger = access.Viewer{SteamID: 31}
)

func send(viewer access.Viewer, handler http.HandlerFunc, id, noteID, query, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/?"+query, strings.NewReader(body))
	r.SetPathValue("id", id)
	r.SetPathValue("noteId", noteID)
	response := httptest.NewRecorder()
	handler(response, r.WithContext(access.WithViewer(r.Context(), viewer)))
	return response
}

func list(t *testing.T, pool *pgxpool.Pool, viewer access.Viewer) []Note {
	t.Helper()
	response := send(viewer, NewListHandler(pool), "", "", "demo=1", "")
	var notes []Note
	if err := json.Unmarshal(response.Body.Bytes(), &notes); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return notes
}

func TestNotes(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}
	create := NewCreateHandler(pool)

	for name, body := range map[string]string{
		"no text":              `{"demoId": "1", "round": 1, "text": " "}`,
		"unknown shape":        `{"demoId": "1", "round": 1, "text": "a", "shapes": [{"kind": "star"}]}`,
		"demo of another team": `{"demoId": "2", "round": 1, "text": "a"}`,
		"unknown round":        `{"demoId": "1", "round": 9, "text": "a"}`,
		"player of nowhere":    `{"demoId": "1", "round": 1, "text": "a", "playerId": "99"}`,
	} {
		if response := send(captain, create, "1", "", "", body); response.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d %s", name, response.Code, response.Body)
		}
	}

	body := `{"demoId": "1", "round": 1, "seconds": 32.5, "playerId": "12", "text": "Wait for the flash",
		"shapes": [{"kind": "arrow", "x": 1, "y": 2, "toX": 3, "toY": 4, "lower": true}]}`
	if response := send(captain, create, "1", "", "", body); response.Code != http.StatusCreated {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	notes := list(t, pool, player)
	if len(notes) != 1 {
		t.Fatalf("expected one note, got %+v", notes)
	}
	note := notes[0]
	if note.PlayerName != "twelve" || note.AuthorName != "11" || note.Seconds != 32.5 || note.Status != StatusToReview ||
		len(note.Shapes) != 1 || note.Shapes[0] != (Shape{"arrow", 1, 2, 3, 4, true}) || !note.CanReview || note.CanDelete {
		t.Errorf("unexpected note: %+v", note)
	}
	if notes := list(t, pool, stranger); len(notes) != 0 {
		t.Errorf("another team with the same demo must not see the note: %+v", notes)
	}
	if other := list(t, pool, teammate)[0]; other.CanReview || other.CanDelete {
		t.Errorf("a teammate only reads: %+v", other)
	}

	status := NewStatusHandler(pool)
	for _, tc := range []struct {
		viewer access.Viewer
		body   string
		want   int
	}{
		{teammate, `{"status": "seen"}`, http.StatusNotFound},
		{player, `{"status": "gone"}`, http.StatusBadRequest},
		{player, `{"status": "seen"}`, http.StatusNoContent},
		{captain, `{"status": "fixed"}`, http.StatusNoContent},
	} {
		if response := send(tc.viewer, status, "1", note.ID, "", tc.body); response.Code != tc.want {
			t.Errorf("%s by %d: got %d", tc.body, tc.viewer.SteamID, response.Code)
		}
	}
	if status := list(t, pool, player)[0].Status; status != StatusFixed {
		t.Errorf("expected the note to be fixed, got %s", status)
	}

	remove := NewDeleteHandler(pool)
	if response := send(player, remove, "1", note.ID, "", ""); response.Code != http.StatusNotFound {
		t.Errorf("only the author or a captain deletes, got %d", response.Code)
	}
	if response := send(captain, remove, "1", note.ID, "", ""); response.Code != http.StatusNoContent {
		t.Errorf("got %d", response.Code)
	}
}

func TestDemoReviewOffersTheTeamsOfTheViewer(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		viewer access.Viewer
		want   string
	}{
		{captain, `[{"id":"1","name":"Us","players":[{"id":"11","name":"11"},{"id":"13","name":"13"},{"id":"12","name":"twelve"}]}],` +
			`"books":[{"teamId":"1","teamName":"Us","opponent":false,"canManage":true,"played":false,"tRounds":[]},` +
			`{"teamId":"2","teamName":"Them","opponent":true,"canManage":true,"played":false,"tRounds":[]}]`},
		{player, `[{"id":"1","name":"Us","players":[{"id":"11","name":"11"},{"id":"13","name":"13"},{"id":"12","name":"twelve"}]}],` +
			`"books":[{"teamId":"1","teamName":"Us","opponent":false,"canManage":false,"played":false,"tRounds":[]},` +
			`{"teamId":"2","teamName":"Them","opponent":true,"canManage":false,"played":false,"tRounds":[]}]`},
		{stranger, `[{"id":"3","name":"Others","players":[{"id":"31","name":"31"}]}],` +
			`"books":[{"teamId":"3","teamName":"Others","opponent":false,"canManage":true,"played":false,"tRounds":[]}]`},
	} {
		response := send(tc.viewer, NewDemoHandler(pool), "1", "", "", "")
		if want := `{"moments":[],"teams":` + tc.want + "}\n"; response.Body.String() != want {
			t.Errorf("got %s", response.Body)
		}
	}
}
