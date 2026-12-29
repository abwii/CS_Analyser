package teams

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestLineupsTellWhoWasMissing(t *testing.T) {
	pool := testdb.New(t)
	insertDemo(t, pool, "de_nuke", 13, 5, 80, []int64{1, 2, 3, 4, 5}, []int64{11, 12, 13, 14, 15})
	insertDemo(t, pool, "de_nuke", 13, 5, 80, []int64{21, 22, 23, 24, 25}, []int64{1, 2, 3, 26, 27})
	insertDemo(t, pool, "de_dust2", 13, 5, 80, []int64{1, 2, 3, 4, 28}, []int64{11, 12, 13, 14, 15})
	team := insertTeam(t, pool, "Home", 1, 2, 3, 4, 5, 6)

	load := func(teamID int64, query string) []Lineup {
		request := httptest.NewRequest(http.MethodGet, "/?"+query, nil)
		request.SetPathValue("id", strconv.FormatInt(teamID, 10))
		recorder := httptest.NewRecorder()
		NewLineupsHandler(pool)(recorder, request.WithContext(access.WithViewer(request.Context(), access.Viewer{Admin: true})))
		var lineups []Lineup
		if err := json.Unmarshal(recorder.Body.Bytes(), &lineups); err != nil {
			t.Fatalf("%v: %s", err, recorder.Body)
		}
		return lineups
	}

	// Six in the roster, five on the server: a substitute left out is not missing.
	missing := map[string][]int{}
	for _, lineup := range load(team, "") {
		missing[lineup.MapName] = append(missing[lineup.MapName], lineup.Missing)
		if len(lineup.Others) != lineup.Missing {
			t.Errorf("expected a name for each stand-in, got %+v", lineup)
		}
	}
	if got := missing["de_dust2"]; len(got) != 1 || got[0] != 1 {
		t.Errorf("expected 1 player missing on dust2, got %v", got)
	}
	if got := missing["de_nuke"]; len(got) != 2 || got[0]+got[1] != 2 {
		t.Errorf("expected 2 players missing in one match on nuke, got %v", got)
	}
	if got := load(team, "map=de_dust2"); len(got) != 1 {
		t.Errorf("expected the match on dust2 only, got %+v", got)
	}

	// Nobody can be missing from a roster that is not known.
	unknown := insertTeam(t, pool, "Unknown")
	if _, err := pool.Exec(context.Background(), "INSERT INTO demo_teams (demo_id, team_id, team_number) SELECT min(id), $1, 3 FROM demos", unknown); err != nil {
		t.Fatal(err)
	}
	if got := load(unknown, ""); len(got) != 1 || got[0].Missing != 0 || len(got[0].Others) != 5 {
		t.Errorf("unexpected lineup of an unknown roster: %+v", got)
	}
}
