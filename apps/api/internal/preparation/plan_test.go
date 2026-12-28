package preparation

import (
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/teams"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
)

func record(name string, matches, wins int) teams.MapRecord {
	return teams.MapRecord{MapName: name, Record: teams.Record{Matches: matches, Wins: wins, Losses: matches - wins}}
}

func TestPlanVetoDropsWhatSuitsTheOpponent(t *testing.T) {
	maps := compareMaps(
		[]string{"ancient", "anubis", "dust2", "inferno", "mirage", "nuke", "train"},
		[]teams.MapRecord{record("mirage", 10, 8), record("nuke", 6, 1), record("dust2", 4, 2)},
		[]teams.MapRecord{record("nuke", 10, 9), record("inferno", 8, 6), record("mirage", 5, 1), record("dust2", 3, 1)},
	)
	if maps[0].MapName != "mirage" || maps[0].Edge <= 0 || maps[6].MapName != "nuke" || maps[6].Edge >= 0 {
		t.Fatalf("unexpected order: %+v", maps)
	}

	steps, err := veto.Steps(veto.FormatBO1, veto.OrderMajor, len(maps))
	if err != nil {
		t.Fatal(err)
	}
	plan := planVeto(steps, true, maps)
	if len(plan.Steps) != 6 || plan.Remaining == "" {
		t.Fatalf("unexpected plan: %+v", plan)
	}
	if first, second := plan.Steps[0], plan.Steps[1]; !first.Ours || first.MapName != "nuke" || !second.Ours || second.MapName != "inferno" {
		t.Errorf("the two best maps of the opponent should go first, got %+v %+v", first, second)
	}
	if third := plan.Steps[2]; third.Ours || third.MapName == "mirage" && third.Action != veto.ActionBan {
		t.Errorf("unexpected third move: %+v", third)
	}

	steps, err = veto.Steps(veto.FormatBO3, veto.OrderAlternate, len(maps))
	if err != nil {
		t.Fatal(err)
	}
	plan = planVeto(steps, false, maps)
	if plan.Steps[0].Ours || !plan.Steps[1].Ours || plan.Steps[1].MapName != "nuke" {
		t.Errorf("the opponent starts here: %+v", plan.Steps)
	}
	// The opponent rarely wins Mirage and drops it first.
	if plan.Steps[0].MapName != "mirage" {
		t.Errorf("expected the opponent to ban Mirage, got %+v", plan.Steps[0])
	}
	if pick := plan.Steps[3]; !pick.Ours || pick.Action != veto.ActionPick || pick.MapName != "dust2" {
		t.Errorf("expected to pick the best map left, got %+v", pick)
	}
}
