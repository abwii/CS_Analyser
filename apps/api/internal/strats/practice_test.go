package strats

import (
	"strings"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

func TestPractice(t *testing.T) {
	throw := matchdata.Throw{Style: matchdata.Jump, Strength: "full", Steady: true, Pitch: -21.456, Yaw: 90}
	strat := Strat{ID: "7", MapName: "de_nuke", Side: matchdata.CT, Name: `B"; quit; echo "`, Roles: []Role{
		{Name: "Anchor", Zone: "Ramp", Steps: []Step{
			{Seconds: 2, Kind: Move, Place: "Ramp"},
			{Seconds: 5, Kind: "smoke", Place: "Lobby", From: &Point{1, 2.5, -3}, Throw: &throw},
			{Seconds: 6, Kind: "flash", Place: "Hut"},
			{Seconds: 7, Kind: "molotov", Place: "Ramp", From: &Point{4, 5, 6}},
		}},
		{Name: "AWP; disconnect\nquit", Steps: []Step{{Seconds: 1, Kind: Move, Place: "Heaven"}}},
		{Zone: "Nowhere"},
	}}
	written := practice(strat, map[string]Point{"Ramp": {10, 20, 30}, "Heaven": {40, 50, 60}})

	for _, want := range []string{
		"sv_cheats 1\r\n",
		`alias role1_place "setpos 10.00 20.00 30.00; echo Your place: Ramp"`,
		`alias role1_1 "setpos 1.00 2.50 -3.00; setang -21.46 90.00 0; give weapon_smokegrenade; slot8; echo smoke Lobby with a jump, left click"`,
		`alias role1_2 "setpos 4.00 5.00 6.00; give weapon_incgrenade; slot10; echo molotov Ramp"`,
		`alias role1 "alias place role1_place; alias nade1 role1_1; alias nade2 role1_2; alias nade3 none;`,
		"bind j nade1\r\n",
		"echo Type role2 to play AWP disconnect quit\r\n",
	} {
		if !strings.Contains(written.File, want) {
			t.Errorf("missing %q in:\n%s", want, written.File)
		}
	}
	for _, line := range strings.Split(written.File, "\r\n") {
		if strings.HasPrefix(line, "quit") || strings.HasPrefix(line, "disconnect") || strings.Contains(line, "; quit") || strings.Count(line, `"`)%2 != 0 {
			t.Errorf("a name must not run as a command: %q", line)
		}
	}
	if written.Command != "exec strat_7" || written.FileName != "strat_7.cfg" || len(written.Roles) != 3 {
		t.Errorf("unexpected practice: %+v", written)
	}
	first := written.Roles[0].Grenades
	if len(first) != 3 || first[0].Key != "j" || first[1].Key != "" || first[2].Key != "l" || first[0].How != "with a jump, left click" {
		t.Errorf("unexpected keys: %+v", first)
	}
	if written.Roles[1].Place != "Heaven" || written.Roles[2].Place != "" || written.Roles[2].Name != "Player 3" {
		t.Errorf("unexpected places: %+v", written.Roles)
	}
}

func TestPracticeKeepsToItsKeys(t *testing.T) {
	steps := make([]Step, maxSteps)
	for i := range steps {
		steps[i] = Step{Kind: "he", Place: "Hut", From: &Point{}}
	}
	grenades := practice(Strat{Roles: []Role{{Steps: steps}}}, nil).Roles[0].Grenades
	if len(grenades) != maxSteps || grenades[len(grenadeKeys)-1].Key != "k" || grenades[len(grenadeKeys)].Key != "" {
		t.Errorf("unexpected keys: %+v", grenades)
	}
}
