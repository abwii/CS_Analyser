package quiz

import (
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

var places = map[string]float64{"BombsiteA": 0, "Ramp": 500, "Middle": 2000, "Tunnel": 3500, "BombsiteB": 4000}

// attack is a round where the five attackers wait somewhere, then walk on a
// site at some instant. An empty site means that they stay there.
func attack(number int, waiting, site string, entered float64) *matchdata.Round {
	round := &matchdata.Round{DemoID: 1, Number: number, Side: matchdata.T, Duration: 80, Tracks: map[int64][]matchdata.Sample{}}
	for id := int64(1); id <= 5; id++ {
		round.Players = append(round.Players, matchdata.Player{SteamID: id, Side: matchdata.T})
		for seconds := 0.0; seconds < 80; seconds += 2 {
			callout := waiting
			if site != "" && seconds >= entered {
				callout = "Bombsite" + site
			}
			round.Tracks[id] = append(round.Tracks[id], matchdata.Sample{Seconds: seconds, Callout: callout, Point: matchdata.Point{X: places[callout]}})
		}
	}
	return round
}

func TestAsk(t *testing.T) {
	defended := attack(6, "Tunnel", "B", 78)
	defended.Side = matchdata.CT
	data := matchdata.Dataset{Rounds: []*matchdata.Round{
		attack(1, "Ramp", "A", 40), attack(2, "Tunnel", "B", 50), attack(3, "Ramp", "B", 60),
		// Already there when the replay stops, and never there.
		attack(4, "Ramp", "A", 10), attack(5, "Middle", "", 0),
		defended,
	}}
	questions := ask(data, matchdata.T)
	if len(questions) != 3 {
		t.Fatalf("expected 3 questions, got %+v", questions)
	}
	for i, want := range []Question{
		{Answer: "A", Site: "A", Guess: "A", Until: 46},
		{Answer: "B", Site: "B", Guess: "B", Until: 56},
		{Answer: TurnsBack, Site: "B", Guess: "A", Until: 66},
	} {
		got := questions[i]
		if got.Answer != want.Answer || got.Site != want.Site || got.Guess != want.Guess || got.Until != want.Until {
			t.Errorf("round %d: expected %+v, got %+v", i+1, want, got)
		}
	}
	if faced := ask(data, matchdata.CT); len(faced) != 1 || faced[0].Answer != "B" || faced[0].Side != matchdata.CT || faced[0].Until != 80 {
		t.Errorf("unexpected attack to defend: %+v", faced)
	}
}

func TestAskNeedsAttackers(t *testing.T) {
	round := attack(1, "Ramp", "A", 40)
	for id := int64(1); id <= 3; id++ {
		round.Kills = append(round.Kills, matchdata.Kill{Seconds: 15, Victim: matchdata.Fighter{SteamID: id, Side: matchdata.T}})
	}
	if questions := ask(matchdata.Dataset{Rounds: []*matchdata.Round{round}}, matchdata.T); len(questions) != 0 {
		t.Errorf("two attackers left do not make a question: %+v", questions)
	}
}
