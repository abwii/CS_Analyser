package strats

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func explore(t *testing.T, pool *pgxpool.Pool) Explorer {
	t.Helper()
	response := send(pool, NewExplorerHandler(pool), "1", "", "map=de_nuke", "")
	var explorer Explorer
	if err := json.Unmarshal(response.Body.Bytes(), &explorer); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return explorer
}

func TestExplorer(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), recognitionSeed); err != nil {
		t.Fatal(err)
	}
	if code := send(pool, NewExplorerHandler(pool), "1", "", "", "").Code; code != http.StatusBadRequest {
		t.Errorf("a map is required, got %d", code)
	}

	explorer := explore(t, pool)
	if explorer.Name != "Us" || explorer.Matches != 1 || len(explorer.Rounds) != 6 || explorer.Rounds[0].Space != "Ramp" || explorer.Rounds[1].Space != "Main" {
		t.Fatalf("unexpected explorer: %+v", explorer)
	}
	if last := explorer.Rounds[5]; last.OwnScore+last.EnemyScore != 5 || last.After == "" || explorer.Rounds[0].After != "" {
		t.Errorf("unexpected score: %+v", last)
	}
	if len(explorer.Groups) != 2 || !reflect.DeepEqual(explorer.Groups[0].Rounds, []int{0, 2, 4}) || explorer.Groups[0].StratID != "" {
		t.Fatalf("expected odd rounds then even ones: %+v", explorer.Groups)
	}

	save := func(body string) int { return send(pool, NewGroupHandler(pool), "1", "", "", body).Code }
	const odd = `"side": "t", "rounds": [{"demoId": "1", "round": 3}, {"demoId": "1", "round": 1}, {"demoId": "1", "round": 5}]`
	for name, body := range map[string]string{
		"no round":         `{"side": "t", "rounds": []}`,
		"no side":          `{"rounds": [{"demoId": "1", "round": 3}]}`,
		"demo of others":   `{"side": "t", "rounds": [{"demoId": "1", "round": 3}, {"demoId": "2", "round": 1}]}`,
		"side not played":  `{"side": "ct", "rounds": [{"demoId": "1", "round": 3}]}`,
		"strat of no book": `{"stratId": "99", ` + odd + `}`,
	} {
		if code := save(body); code != http.StatusBadRequest {
			t.Errorf("%s: got %d", name, code)
		}
	}
	if strats := load(t, pool, "1").Strats; len(strats) != 0 {
		t.Fatalf("a refused group must leave nothing behind: %+v", strats)
	}

	if code := save(`{"name": "Ramp rush", ` + odd + `}`); code != http.StatusCreated {
		t.Fatalf("got %d", code)
	}
	strat := load(t, pool, "1").Strats[0]
	if strat.Name != "Ramp rush" || strat.Source == nil || strat.Source.Round != 3 {
		t.Errorf("unexpected strat: %+v", strat)
	}
	explorer = explore(t, pool)
	if explorer.Groups[0].StratID != strat.ID || explorer.Rounds[4].StratID != strat.ID || explorer.Rounds[1].StratID != "" {
		t.Errorf("the group must be known by its name: %+v", explorer.Groups)
	}
	if code := save(`{"stratId": "` + strat.ID + `", ` + odd + `}`); code != http.StatusCreated {
		t.Errorf("a group can be one of the book, got %d", code)
	}
}
