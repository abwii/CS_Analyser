package strats

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestClassicsAreComplete(t *testing.T) {
	perMap := map[string]int{}
	for _, strat := range classics {
		if err := strat.validate(); err != nil {
			t.Errorf("%s, %s: %v", strat.MapName, strat.Name, err)
		}
		if len(strat.Roles) != 5 {
			t.Errorf("%s, %s: expected 5 roles, got %d", strat.MapName, strat.Name, len(strat.Roles))
		}
		translated := inFrench(strat)
		texts := []string{translated.Name, translated.Description}
		for _, role := range translated.Roles {
			texts = append(texts, role.Name, role.Task)
		}
		if slices.Contains(texts, "") {
			t.Errorf("%s, %s: a text has no French", strat.MapName, strat.Name)
		}
		if err := translated.validate(); err != nil {
			t.Errorf("%s, %s: %v", strat.MapName, translated.Name, err)
		}
		perMap[strat.MapName]++
	}
	for _, mapName := range []string{"de_ancient", "de_anubis", "de_cache", "de_dust2", "de_inferno", "de_mirage", "de_nuke"} {
		if perMap[mapName] < 5 {
			t.Errorf("%s: expected at least 5 plans, got %d", mapName, perMap[mapName])
		}
	}
}

func TestValidate(t *testing.T) {
	valid := func() Strat {
		return Strat{MapName: "de_nuke", Side: "t", Type: TypeRush, Name: "Rush", Roles: []Role{
			{PlayerID: "1", Steps: []Step{{Seconds: 9, Kind: "smoke", Place: "Hut"}, {Seconds: 3, Kind: Move, Place: "Lobby"}}}, {PlayerID: ""}, {PlayerID: ""},
		}}
	}
	strat := valid()
	if err := strat.validate(); err != nil {
		t.Fatal(err)
	}
	if strat.Roles[0].Steps[0].Place != "Lobby" {
		t.Errorf("steps must be in order: %+v", strat.Roles[0].Steps)
	}
	for name, change := range map[string]func(*Strat){
		"map":          func(s *Strat) { s.MapName = "" },
		"side":         func(s *Strat) { s.Side = "attack" },
		"type":         func(s *Strat) { s.Type = "trick" },
		"buy":          func(s *Strat) { s.Buy = "rich" },
		"name":         func(s *Strat) { s.Name = "  " },
		"six players":  func(s *Strat) { s.Roles = make([]Role, 6) },
		"same player":  func(s *Strat) { s.Roles[1].PlayerID = "1" },
		"player id":    func(s *Strat) { s.Roles[1].PlayerID = "x" },
		"step kind":    func(s *Strat) { s.Roles[0].Steps[0].Kind = "decoy" },
		"step place":   func(s *Strat) { s.Roles[0].Steps[0].Place = "" },
		"step seconds": func(s *Strat) { s.Roles[0].Steps[0].Seconds = 500 },
	} {
		strat := valid()
		change(&strat)
		if strat.validate() == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

// Players 1 to 5 stage on Ramp for 40 s then enter A, player 5 stays at Middle.
func attackRound() *matchdata.Round {
	round := &matchdata.Round{Side: matchdata.T, Buy: "full", EnemyBuy: "eco", Duration: 90, MapName: "de_ancient", Tracks: map[int64][]matchdata.Sample{}}
	for steamID := int64(1); steamID <= 5; steamID++ {
		round.Players = append(round.Players, matchdata.Player{SteamID: steamID, Side: matchdata.T})
		for second := 0.0; second <= 80; second += 2 {
			sample := matchdata.Sample{Seconds: second, Callout: "TSpawn", Point: matchdata.Point{X: float64(steamID)}}
			switch {
			case steamID == 5 && second >= 10:
				sample.Callout, sample.X = "Middle", 4000
			case second >= 40:
				sample.Callout = "BombsiteA"
			case second >= 10:
				sample.Callout = "Ramp"
			}
			round.Tracks[steamID] = append(round.Tracks[steamID], sample)
		}
	}
	round.Players[1].PrimaryWeapon = "AWP"
	round.Players = append(round.Players, matchdata.Player{SteamID: 6, Side: matchdata.CT})
	victim := matchdata.Fighter{SteamID: 6, Side: matchdata.CT}
	round.Kills = []matchdata.Kill{{Seconds: 41, Attacker: &matchdata.Fighter{SteamID: 3, Side: matchdata.T}, Victim: victim}}
	for i := range 3 {
		round.Grenades = append(round.Grenades, matchdata.Grenade{
			Kind: "smoke", SteamID: 4, Side: matchdata.T,
			Thrown: &matchdata.Sample{Seconds: 34 + float64(i), Callout: "Ramp"},
			Landed: &matchdata.Sample{Seconds: 36 + float64(i), Callout: "Alley", Point: matchdata.Point{X: 7.4}},
		})
	}
	return round
}

func TestDraftOfAnAttack(t *testing.T) {
	round := attackRound()
	strat := draft(round, matchdata.T, []int64{1, 2, 3})
	if strat.Name != "A execute" || strat.Type != TypeExecute || strat.Buy != "full" || strat.MapName != "de_ancient" {
		t.Errorf("unexpected strat: %+v", strat)
	}
	if err := strat.validate(); err != nil {
		t.Errorf("a draft must be ready to save: %v", err)
	}
	names, players := []string{}, []string{}
	for _, role := range strat.Roles {
		names = append(names, role.Name)
		players = append(players, role.PlayerID)
	}
	if got := strings.Join(names, " "); got != "Rifler AWP Entry Support Lurk" {
		t.Errorf("unexpected roles: %s", got)
	}
	if got := strings.Join(players, ","); got != "1,2,3,," {
		t.Errorf("only the roster gets roles by name, got %s", got)
	}
	support := strat.Roles[3]
	if support.Zone != "Ramp" || len(support.Steps) != 5 || support.Steps[0] != (Step{Seconds: 10, Kind: Move, Place: "Ramp"}) ||
		support.Steps[1].Kind != "smoke" || support.Steps[1].Place != "Alley" || support.Steps[1].To.X != 7 || support.Steps[4].Place != "BombsiteA" {
		t.Errorf("unexpected support: %+v", support)
	}
}

func TestAttackTypes(t *testing.T) {
	round := attackRound()
	round.Grenades = nil
	if strat := draft(round, matchdata.T, nil); strat.Type != TypeDefault || strat.Name != "A default" {
		t.Errorf("without grenades, got %+v", strat)
	}
	for _, steamID := range []int64{3, 4} {
		for i := range round.Tracks[steamID] {
			if round.Tracks[steamID][i].Callout == "Ramp" {
				round.Tracks[steamID][i].Callout = "MainHall"
			}
		}
	}
	if strat := draft(round, matchdata.T, nil); strat.Type != TypeSplit {
		t.Errorf("two groups, got %s", strat.Type)
	}
	for _, track := range round.Tracks {
		for i := range track {
			track[i].Seconds /= 2
		}
	}
	if strat := draft(round, matchdata.T, nil); strat.Type != TypeRush {
		t.Errorf("in 20 seconds, got %s", strat.Type)
	}
	if strat := draft(round, matchdata.CT, nil); strat.Name != "CT setup" || strat.Buy != "eco" || len(strat.Roles) != 1 {
		t.Errorf("unexpected setup: %+v", strat)
	}
}

const seed = `
INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Us', NULL), (2, 'Them', 1);
INSERT INTO team_members (team_id, steamid, role) VALUES (1, 11, 'captain');
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name) VALUES
	(1, 'b', 'ours', 13, 4, '[]', '[]', 'de_nuke'), (2, 'b', 'other', 13, 4, '[]', '[]', 'de_nuke');
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1);
INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT d, 1, 90, 0, 0, 'eco', 0, 0, 'full' FROM generate_series(1, 2) d;
INSERT INTO demo_kills (demo_id, number, round, seconds, headshot, victim_steamid, victim_team, victim_callout, flash_assist) VALUES
	(1, 1, 1, 30, false, 5, 'attack', 'Trophy', false);`

func send(pool *pgxpool.Pool, handler http.HandlerFunc, teamID, stratID, query, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/?"+query, strings.NewReader(body))
	r.SetPathValue("id", teamID)
	r.SetPathValue("stratId", stratID)
	response := httptest.NewRecorder()
	handler(response, r.WithContext(access.WithViewer(r.Context(), access.Viewer{SteamID: 11})))
	return response
}

func load(t *testing.T, pool *pgxpool.Pool, teamID string) Book {
	t.Helper()
	response := send(pool, NewBookHandler(pool), teamID, "", "", "")
	var book Book
	if err := json.Unmarshal(response.Body.Bytes(), &book); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return book
}

func TestBook(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}

	starter := NewStarterHandler(pool)
	if response := send(pool, starter, "1", "", "", `{"mapName": "de_nuke"}`); strings.TrimSpace(response.Body.String()) != `{"added":5}` {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	if response := send(pool, starter, "1", "", "", `{"mapName": "de_nuke"}`); strings.TrimSpace(response.Body.String()) != `{"added":0}` {
		t.Errorf("the same plans must not be added twice: %s", response.Body)
	}
	if response := send(pool, starter, "1", "", "", `{"mapName": "de_nuke", "language": "fr"}`); strings.TrimSpace(response.Body.String()) != `{"added":0}` {
		t.Errorf("a plan must not be added again in another language: %s", response.Body)
	}
	if response := send(pool, starter, "1", "", "", `{"mapName": "de_office"}`); response.Code != http.StatusNotFound {
		t.Errorf("got %d", response.Code)
	}

	// A strat of the opponent goes in another book, and keeps its source.
	create := func(demoID string) {
		t.Helper()
		body := `{"mapName": "de_nuke", "side": "ct", "type": "retake", "name": "Retake", "source": {"demoId": "` + demoID + `", "round": 1},
			"roles": [{"name": "First", "steps": [{"seconds": 60, "kind": "flash", "place": "BombsiteA", "to": {"x": 1, "y": 2, "z": 3}}]}]}`
		if response := send(pool, NewCreateHandler(pool), "2", "", "", body); response.Code != http.StatusCreated {
			t.Fatalf("%d %s", response.Code, response.Body)
		}
	}
	create("1")
	if book := load(t, pool, "1"); len(book.Strats) != 5 || !strings.Contains(strings.Join(book.Places["de_nuke"], " "), "Trophy") {
		t.Errorf("unexpected book: %+v", book)
	}
	theirs := load(t, pool, "2").Strats
	if len(theirs) != 1 || theirs[0].Source == nil || *theirs[0].Source != (Source{"1", 1}) || theirs[0].Buy != "" ||
		*theirs[0].Roles[0].Steps[0].To != (Point{1, 2, 3}) {
		t.Fatalf("unexpected book of the opponent: %+v", theirs)
	}
	create("2")
	if strats := load(t, pool, "2").Strats; len(strats) != 2 || (strats[0].Source != nil && strats[1].Source != nil) {
		t.Errorf("a demo out of reach must not be kept as the source: %+v", strats)
	}

	if _, err := pool.Exec(context.Background(), `INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds, callout) VALUES
		(1, 999, 90, 1, 'defense', 0, 0, 0, 1, 'BombsiteA'), (1, 999, 90, 2, 'defense', 90, 0, 0, 2, 'BombsiteA'), (1, 999, 90, 3, 'defense', 300, 0, 0, 3, 'BombsiteA'),
		(1, 999, 90, 4, 'attack', 130, 0, 0, 4, 'BombsiteA')`); err != nil {
		t.Fatal(err)
	}
	spots, err := loadSpots(access.WithViewer(context.Background(), access.Viewer{Admin: true}), pool, Strat{MapName: "de_nuke", Side: "ct", Roles: []Role{{Zone: "BombsiteA"}, {}}})
	if err != nil || len(spots) != 1 || spots["BombsiteA"] != (Point{90, 0, 0}) {
		t.Errorf("a place is where a player of the side stood, the closest to the middle: %+v, %v", spots, err)
	}
	practiceOf := func(team, strat string) int { return send(pool, NewPracticeHandler(pool), team, strat, "", "").Code }
	if own, other := practiceOf("2", theirs[0].ID), practiceOf("1", theirs[0].ID); own != http.StatusOK || other != http.StatusNotFound {
		t.Errorf("a strat is only written for its own team, got %d and %d", own, other)
	}

	update := `{"mapName": "de_nuke", "side": "t", "type": "fake", "buy": "force", "name": "Fake"}`
	if response := send(pool, NewUpdateHandler(pool), "1", theirs[0].ID, "", update); response.Code != http.StatusNotFound {
		t.Errorf("a strat only changes through its own team, got %d", response.Code)
	}
	if response := send(pool, NewUpdateHandler(pool), "2", theirs[0].ID, "", update); response.Code != http.StatusNoContent {
		t.Errorf("%d %s", response.Code, response.Body)
	}
	if response := send(pool, NewDeleteHandler(pool), "2", theirs[0].ID, "", ""); response.Code != http.StatusNoContent {
		t.Errorf("got %d", response.Code)
	}

	draftOf := func(query string) int { return send(pool, NewDraftHandler(pool), "1", "", query, "").Code }
	for query, want := range map[string]int{
		"demo=1&round=1&side=t": http.StatusOK,
		"demo=1&round=7&side=t": http.StatusNotFound,
		"demo=2&round=1&side=t": http.StatusNotFound,
		"demo=1&round=1":        http.StatusBadRequest,
	} {
		if got := draftOf(query); got != want {
			t.Errorf("%s: expected %d, got %d", query, want, got)
		}
	}
}
