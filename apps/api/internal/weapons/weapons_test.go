package weapons

import (
	"slices"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const me, mate, enemy = 1, 2, 9

func kill(attacker int64, weapon string, victim int64, held string, metres float64) matchdata.Kill {
	side := func(id int64) string {
		if id == enemy {
			return matchdata.CT
		}
		return matchdata.T
	}
	return matchdata.Kill{
		Weapon: weapon, VictimWeapon: held, Headshot: metres < closeMetres,
		Attacker: &matchdata.Fighter{SteamID: attacker, Side: side(attacker), At: &matchdata.Point{X: metres * unitsPerMetre}},
		Victim:   matchdata.Fighter{SteamID: victim, Side: side(victim), At: &matchdata.Point{}},
	}
}

func repeat(times int, kills ...matchdata.Kill) []matchdata.Kill { return slices.Repeat(kills, times) }

func match(demoID int64, kills ...[]matchdata.Kill) *matchdata.Round {
	return &matchdata.Round{DemoID: demoID, Number: 1, Side: matchdata.T, Kills: slices.Concat(kills...)}
}

func lineOf(lines []*Line, id string) *Line {
	for _, line := range lines {
		if line.ID == id {
			return line
		}
	}
	return nil
}

func TestBuild(t *testing.T) {
	data := matchdata.Dataset{Rounds: []*matchdata.Round{
		match(1, repeat(25, kill(me, "ak47", enemy, "awp", 5)), repeat(5, kill(enemy, "awp", me, "ak47", 5))),
		match(2,
			repeat(8, kill(me, "ak47", enemy, "m4a1", 5)), repeat(22, kill(enemy, "m4a1", me, "ak47", 30)),
			repeat(18, kill(me, "awp", enemy, "m4a1", 30)), repeat(7, kill(enemy, "m4a1", me, "awp", 15)),
			repeat(30, kill(mate, "ak47", enemy, "m4a1", 15)), repeat(20, kill(enemy, "m4a1", mate, "ak47", 15)),
			repeat(3, kill(enemy, "m4a1", me, "flashbang", 15)),
			// Neither is a duel.
			repeat(4, kill(me, "hegrenade", enemy, "m4a1", 15)), repeat(4, kill(me, "ak47", mate, "ak47", 15)),
		),
	}}
	report := build(data, me, 1)
	if report.Matches != 1 || report.BeforeMatches != 1 || report.DuelMatches != 1 || len(report.Rounds) != 1 {
		t.Fatalf("unexpected periods: %+v", report)
	}
	ids := []string{}
	for _, group := range report.Groups {
		ids = append(ids, group.ID)
	}
	if !slices.Equal(ids, []string{All, Rifles, AWP, NoGun}) {
		t.Fatalf("unexpected groups: %v", ids)
	}
	rifles := report.Groups[1]
	if rifles.Now != (Tally{8, 8, 8, 22}) || rifles.Before != (Tally{25, 25, 25, 5}) || rifles.Mates != (Tally{30, 0, 30, 20}) {
		t.Errorf("unexpected rifles: %+v", rifles.Line)
	}
	if rifles.VsBefore != Worse || rifles.VsMates != Worse || !slices.Equal(rifles.LostRounds, []int{0}) {
		t.Errorf("expected worse than before and than the teammates: %+v", rifles.Line)
	}
	if long := lineOf(rifles.Distances, "long"); long == nil || long.Now.Lost != 22 || long.Now.Won != 0 || long.VsMates != "" {
		t.Errorf("unexpected long duels: %+v", long)
	}
	if all := report.Groups[0]; all.Now != (Tally{26, 8, 26, 32}) {
		t.Errorf("unexpected total: %+v", all.Now)
	}
	if report.MostLost != "ak47" || report.Weakest != "ak47" {
		t.Errorf("expected the AK-47, got %q and %q", report.MostLost, report.Weakest)
	}
}

func TestBuildConcludesNothingFromLittle(t *testing.T) {
	few := build(matchdata.Dataset{Rounds: []*matchdata.Round{match(1, repeat(10, kill(enemy, "awp", me, "ak47", 5)))}}, me, 10)
	if few.MostLost != "" || few.Weakest != "" || few.Groups[0].VsMates != "" {
		t.Errorf("ten duels do not tell: %+v", few)
	}
	// A demo that does not say what the victims held only counts for kills.
	old := build(matchdata.Dataset{Rounds: []*matchdata.Round{
		match(1, repeat(30, kill(me, "ak47", enemy, "", 5)), repeat(30, kill(enemy, "ak47", me, "", 5))),
	}}, me, 10)
	if old.DuelMatches != 0 || old.Groups[0].Now != (Tally{Kills: 30, Headshots: 30}) {
		t.Errorf("unexpected duels: %+v", old.Groups[0].Now)
	}
	if none := build(matchdata.Dataset{}, me, 10); len(none.Groups) != 0 || none.Rounds == nil {
		t.Errorf("unexpected report: %+v", none)
	}
}
