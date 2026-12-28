package players

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/radar"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestComputeBoundsEmptyPositions(t *testing.T) {
	bounds := computeBounds([]Point{})
	if bounds != (radar.Bounds{}) {
		t.Fatalf("expected zero bounds, got %+v", bounds)
	}
}

func TestComputeBoundsAppliesMinimumPadding(t *testing.T) {
	positions := []Point{{X: 100, Y: 100}, {X: 100, Y: 100}}
	bounds := computeBounds(positions)

	if bounds.MinX != 100-minBoundsPadding || bounds.MaxX != 100+minBoundsPadding {
		t.Fatalf("expected minimum padding on x, got %+v", bounds)
	}
	if bounds.MinY != 100-minBoundsPadding || bounds.MaxY != 100+minBoundsPadding {
		t.Fatalf("expected minimum padding on y, got %+v", bounds)
	}
}

func TestComputeBoundsAppliesRatioPaddingForLargeRanges(t *testing.T) {
	positions := []Point{{X: 0, Y: 0}, {X: 10000, Y: 2000}}
	bounds := computeBounds(positions)

	expectedPadX := boundsPaddingRatio * 10000
	expectedPadY := boundsPaddingRatio * 2000

	if bounds.MinX != -expectedPadX || bounds.MaxX != 10000+expectedPadX {
		t.Fatalf("expected ratio padding on x, got %+v", bounds)
	}
	if bounds.MinY != -expectedPadY || bounds.MaxY != 2000+expectedPadY {
		t.Fatalf("expected ratio padding on y, got %+v", bounds)
	}
}

func TestComputeBoundsTracksActualMinMax(t *testing.T) {
	positions := []Point{
		{X: 50, Y: -20},
		{X: -30, Y: 80},
		{X: 10, Y: 10},
	}
	bounds := computeBounds(positions)

	if bounds.MinX != -30-minBoundsPadding {
		t.Fatalf("expected minX -30 with padding, got %v", bounds.MinX)
	}
	if bounds.MaxX != 50+minBoundsPadding {
		t.Fatalf("expected maxX 50 with padding, got %v", bounds.MaxX)
	}
	if bounds.MinY != -20-minBoundsPadding {
		t.Fatalf("expected minY -20 with padding, got %v", bounds.MinY)
	}
	if bounds.MaxY != 80+minBoundsPadding {
		t.Fatalf("expected maxY 80 with padding, got %v", bounds.MaxY)
	}
}

// insertPositions records a demo where player 1 has one sample per side, at
// x = tCoord 10 seconds into the round as T, and x = -tCoord at 20 seconds as CT.
func insertPositions(t *testing.T, pool *pgxpool.Pool, key, mapName string, tCoord float64) {
	t.Helper()
	_, err := pool.Exec(
		context.Background(),
		`WITH demo AS (
			INSERT INTO demos (s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name, played_at)
			VALUES ('bucket', $1, 13, 7, '[]', '[]', $2, clock_timestamp()) RETURNING id
		), stats AS (
			INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) SELECT id, 1, 0, 0, 0, 0, 0 FROM demo
		)
		INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds)
		SELECT id, 1, 1, 1, 'attack', $3::float8, 0, 0, 10 FROM demo
		UNION ALL SELECT id, 1, 2, 2, 'defense', -$3::float8, 0, 0, 20 FROM demo`,
		key, mapName, tCoord,
	)
	if err != nil {
		t.Fatal(err)
	}
}

func TestLoadPlayerPositionsKeepsMapsSidesAndTimesApart(t *testing.T) {
	pool := testdb.New(t)
	insertPositions(t, pool, "a", "de_nuke", 10)
	insertPositions(t, pool, "b", "de_mirage", 20)

	cases := []struct {
		query, wantMap string
		want           []float64
	}{
		{"", "de_mirage", []float64{-20, 20}},
		{"map=de_nuke", "de_nuke", []float64{-10, 10}},
		{"map=de_nuke&side=t", "de_nuke", []float64{10}},
		{"map=de_nuke&side=ct", "de_nuke", []float64{-10}},
		{"map=de_nuke&to=20", "de_nuke", []float64{10}},
		{"map=de_nuke&from=20", "de_nuke", []float64{-10}},
		{"map=de_nuke&side=t&from=11&to=30", "de_nuke", nil},
		{"map=de_dust2", "de_dust2", nil},
	}
	for _, c := range cases {
		query, err := url.ParseQuery(c.query)
		if err != nil {
			t.Fatal(err)
		}
		filter, err := parsePositionFilter(query)
		if err != nil {
			t.Fatal(err)
		}
		positions, err := loadPlayerPositions(context.Background(), pool, 1, filter, "")
		if err != nil {
			t.Fatal(err)
		}
		var xs []float64
		for _, point := range positions.Points {
			xs = append(xs, point.X)
		}
		slices.Sort(xs)
		if positions.Map.Name != c.wantMap || !slices.Equal(xs, c.want) {
			t.Errorf("%q: got %v on %q", c.query, xs, positions.Map.Name)
		}
		if !slices.Equal(positions.Maps, []string{"de_mirage", "de_nuke"}) {
			t.Errorf("expected the last played map first, got %v", positions.Maps)
		}
	}
}

func TestPositionsHandlerRejectsInvalidFilters(t *testing.T) {
	for _, query := range []string{"side=both", "from=soon", "to=-5"} {
		request := httptest.NewRequest(http.MethodGet, "/players/1/positions?"+query, nil)
		request.SetPathValue("id", "1")
		recorder := httptest.NewRecorder()
		NewPositionsHandler(nil, "")(recorder, request)
		if recorder.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", query, recorder.Code)
		}
	}
}
