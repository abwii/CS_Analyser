package signature

import (
	"reflect"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

var zones = map[string]float64{"TSpawn": 0, "Ramp": 1000, "Main": 1400, "Long": 6000, "BombsiteA": 2000, "BombsiteB": 8000}

// play builds a round where each T player goes from the spawn to their area at
// the given time.
func play(moveAt float64, areas ...string) *matchdata.Round {
	round := &matchdata.Round{Side: matchdata.T, Duration: 60, Tracks: map[int64][]matchdata.Sample{}}
	for i, area := range areas {
		steamID := int64(i + 1)
		round.Players = append(round.Players, matchdata.Player{SteamID: steamID, Side: matchdata.T})
		for second := 0.0; second < 60; second += 2 {
			zone := "TSpawn"
			if second >= moveAt {
				zone = area
			}
			round.Tracks[steamID] = append(round.Tracks[steamID], matchdata.Sample{Seconds: second, Callout: zone, Point: matchdata.Point{X: zones[zone]}})
		}
	}
	return round
}

func withSmoke(round *matchdata.Round, zone string, seconds float64) *matchdata.Round {
	round.Grenades = append(round.Grenades, matchdata.Grenade{
		Kind: "smoke", SteamID: 1, Side: matchdata.T, Landed: &matchdata.Sample{Seconds: seconds, Callout: zone, Point: matchdata.Point{X: zones[zone]}},
	})
	return round
}

func TestSignatureCountsPlayersByArea(t *testing.T) {
	round := withSmoke(play(10, "Ramp", "Ramp", "Long"), "Main", 12)
	round.Players = append(round.Players, matchdata.Player{SteamID: 9, Side: matchdata.CT})
	attacker := matchdata.Fighter{SteamID: 1, Side: matchdata.T, Callout: "Ramp"}
	round.Kills = []matchdata.Kill{{Seconds: 20, Attacker: &attacker, Victim: matchdata.Fighter{SteamID: 9, Side: matchdata.CT, Callout: "Main"}}}

	signature := Of(round, matchdata.T)
	if !reflect.DeepEqual(signature.Zones[1], []string{"TSpawn", "TSpawn", "TSpawn"}) || !reflect.DeepEqual(signature.Zones[2], []string{"Long", "Ramp", "Ramp"}) {
		t.Errorf("unexpected areas: %v", signature.Zones)
	}
	if want := []Event{{"smoke", "Main", 12}}; !reflect.DeepEqual(signature.Grenades, want) {
		t.Errorf("unexpected grenades: %v", signature.Grenades)
	}
	if want := []Event{{"", "Ramp", 20}}; !reflect.DeepEqual(signature.Fights, want) {
		t.Errorf("a duel counts where the side stood, got %v", signature.Fights)
	}
}

func TestDistance(t *testing.T) {
	reference := withSmoke(play(10, "Ramp", "Ramp", "Ramp", "Main", "Long"), "BombsiteA", 30)
	rounds := map[string]*matchdata.Round{
		"same":          withSmoke(play(10, "Ramp", "Ramp", "Ramp", "Main", "Long"), "BombsiteA", 30),
		"other roles":   withSmoke(play(10, "Long", "Main", "Ramp", "Ramp", "Ramp"), "BombsiteA", 30),
		"5 s later":     withSmoke(play(15, "Ramp", "Ramp", "Ramp", "Main", "Long"), "BombsiteA", 35),
		"one step away": withSmoke(play(10, "Ramp", "Ramp", "Main", "Main", "Long"), "BombsiteA", 30),
		"other side":    withSmoke(play(10, "Long", "Long", "Long", "Long", "Long"), "BombsiteB", 30),
	}
	all := []*matchdata.Round{reference}
	for _, round := range rounds {
		all = append(all, round)
	}
	atlas := NewAtlas(all)
	from := Of(reference, matchdata.T)
	distance := func(name string) float64 { return atlas.Distance(from, Of(rounds[name], matchdata.T), 60) }

	for _, name := range []string{"same", "other roles"} {
		if got := distance(name); got != 0 {
			t.Errorf("%s: expected 0, got %.3f", name, got)
		}
	}
	for _, name := range []string{"5 s later", "one step away"} {
		if got := distance(name); got <= 0 || got > 0.1 {
			t.Errorf("%s: expected a small distance, got %.3f", name, got)
		}
	}
	if got := distance("other side"); got < 0.5 {
		t.Errorf("another strat must be far, got %.3f", got)
	}
	there, back := atlas.Distance(from, Of(rounds["other side"], matchdata.T), 60), atlas.Distance(Of(rounds["other side"], matchdata.T), from, 60)
	if there-back > 1e-9 || back-there > 1e-9 {
		t.Errorf("distance must not depend on the order: %f and %f", there, back)
	}
}

func TestConfidence(t *testing.T) {
	previous := 0.0
	for until := 10.0; until <= 60; until += 5 {
		confidence := Confidence(0.05, until)
		if confidence < previous {
			t.Errorf("the same match must say more later: %.2f at %.0f s", confidence, until)
		}
		previous = confidence
	}
	if Confidence(0.2, 60) <= Confidence(0.45, 60) || Confidence(0.9, 60) != 0 {
		t.Error("a far match must be worth less")
	}
	if Confidence(0.5, 60) >= MinConfidence || Confidence(0.35, 60) < MinConfidence {
		t.Error("unexpected threshold")
	}
}

func TestReasons(t *testing.T) {
	one := Of(withSmoke(play(10, "Ramp", "Ramp", "Long"), "BombsiteA", 30), matchdata.T)
	other := Of(withSmoke(withSmoke(play(10, "Ramp", "Ramp", "Main"), "BombsiteA", 34), "BombsiteB", 30), matchdata.T)
	want := []Reason{{Kind: ZoneReason, Zone: "Ramp", Players: 2}, {Kind: "smoke", Zone: "BombsiteA", Seconds: 30, OtherSeconds: 34}}
	if got := Reasons(one, other, 60); !reflect.DeepEqual(got, want) {
		t.Errorf("unexpected reasons: %+v", got)
	}
	if got := Reasons(one, other, 20); len(got) != 1 {
		t.Errorf("the smoke comes later: %+v", got)
	}
}

func TestGroups(t *testing.T) {
	rounds := []*matchdata.Round{
		play(10, "Ramp", "Ramp", "Ramp", "Main", "Main"),
		play(10, "Long", "Long", "Long", "Long", "Long"),
		play(12, "Main", "Main", "Ramp", "Ramp", "Ramp"),
		play(10, "Ramp", "Ramp", "Main", "Main", "Main"),
		play(10, "BombsiteB", "BombsiteB", "BombsiteB", "BombsiteB", "BombsiteB"),
	}
	starts := []Signature{}
	for _, round := range rounds {
		starts = append(starts, Of(round, matchdata.T))
	}
	atlas := NewAtlas(rounds)
	if got, want := atlas.Groups(starts), []Group{{Members: []int{0, 2, 3}, Typical: 0}}; !reflect.DeepEqual(got, want) {
		t.Errorf("expected the three rounds through Ramp, got %+v", got)
	}
	if got := atlas.Groups(nil); len(got) != 0 {
		t.Errorf("unexpected groups: %+v", got)
	}
}

func TestArea(t *testing.T) {
	atlas := NewAtlas([]*matchdata.Round{play(10, "Ramp", "Main", "Long", "BombsiteA", "BombsiteB")})
	for zone, want := range map[string]string{"Ramp": AreaA, "BombsiteB": AreaB, "Long": AreaB, "TSpawn": "", "Nowhere": ""} {
		if got := atlas.Area(zone); got != want {
			t.Errorf("%s: expected %q, got %q", zone, want, got)
		}
	}
	if got := NewAtlas([]*matchdata.Round{play(10, "Ramp")}).Area("Ramp"); got != "" {
		t.Errorf("nothing can be told without the sites, got %q", got)
	}
}
