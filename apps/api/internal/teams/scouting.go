package teams

import (
	"context"
	"errors"
	"log"
	"net/http"
	"sort"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

// ActiveMapsFunc returns the names of the maps currently in the pool.
type ActiveMapsFunc func(ctx context.Context) ([]string, error)

type Tendency string

const (
	Preferred Tendency = "preferred"
	Avoided   Tendency = "avoided"
	Neutral   Tendency = "neutral"
	Unknown   Tendency = "unknown"
)

// MapScouting is what the demos say about a team on one map of the pool.
type MapScouting struct {
	MapRecord
	Tendency Tendency `json:"tendency"`
	// PickProbability is an estimate in percent; it adds up to 100 over the pool.
	PickProbability float64 `json:"pickProbability"`
}

type Scouting struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Matches only counts the maps of the active pool.
	Matches int `json:"matches"`
	// Reliable is false when there are too few matches to call tendencies.
	Reliable bool          `json:"reliable"`
	Maps     []MapScouting `json:"maps"`
	Players  []PlayerLine  `json:"players"`
}

// minScoutedMatches is the sample under which no tendency is reported.
const minScoutedMatches = 5

// NewScoutingHandler estimates which maps a team is likely to pick or avoid.
// Demos hold no veto data, so this is inferred from what the team played.
func NewScoutingHandler(pool *pgxpool.Pool, activeMaps ActiveMapsFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}

		types, err := matchtype.ParseFilter(r.URL.Query().Get("types"))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		scouting, err := loadScouting(r.Context(), pool, activeMaps, teamID, demoFilter{types, access.FromContext(r.Context()).DemoFilter()})
		if errors.Is(err, errTeamNotFound) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to load team scouting: %v", err)
			http.Error(w, "failed to load team scouting", http.StatusInternalServerError)
			return
		}
		writeJSON(w, scouting)
	}
}

func loadScouting(ctx context.Context, pool *pgxpool.Pool, activeMaps ActiveMapsFunc, teamID int64, filter demoFilter) (Scouting, error) {
	name, err := loadTeamName(ctx, pool, teamID)
	if err != nil {
		return Scouting{}, err
	}
	mapPool, err := activeMaps(ctx)
	if err != nil {
		return Scouting{}, err
	}
	records, err := loadMapRecords(ctx, pool, teamID, filter)
	if err != nil {
		return Scouting{}, err
	}
	players, err := loadPlayerLines(ctx, pool, teamID, filter)
	if err != nil {
		return Scouting{}, err
	}

	maps, matches := scoutMaps(records, mapPool)
	return Scouting{
		ID:       strconv.FormatInt(teamID, 10),
		Name:     name,
		Matches:  matches,
		Reliable: matches >= minScoutedMatches,
		Maps:     maps,
		Players:  players,
	}, nil
}

// scoutMaps rates every map of the pool, most likely pick first. The weight
// of a map is how often it was played times how often it was won, both
// smoothed so that a map never played keeps a small chance and a single win
// does not count as a 100% win rate.
func scoutMaps(records []MapRecord, mapPool []string) ([]MapScouting, int) {
	byName := map[string]Record{}
	for _, record := range records {
		byName[record.MapName] = record.Record
	}

	total := 0
	for _, name := range mapPool {
		total += byName[name].Matches
	}

	maps := make([]MapScouting, 0, len(mapPool))
	weights := 0.0
	for _, name := range mapPool {
		record := byName[name]
		played := float64(record.Matches)
		winRate := (float64(record.Wins) + float64(record.Draws)/2 + 1) / (played + 2)
		weight := (played + 1) * winRate
		weights += weight
		maps = append(maps, MapScouting{
			MapRecord:       MapRecord{MapName: name, Record: record},
			Tendency:        tendency(record.Matches, total, len(mapPool)),
			PickProbability: weight,
		})
	}
	for i := range maps {
		maps[i].PickProbability = maps[i].PickProbability / weights * 100
	}
	sort.SliceStable(maps, func(i, j int) bool { return maps[i].PickProbability > maps[j].PickProbability })
	return maps, total
}

// tendency compares a map with an even split of the matches over the pool:
// preferred from 1.5 times that share, avoided under half of it.
func tendency(matches, total, poolSize int) Tendency {
	if total < minScoutedMatches {
		return Unknown
	}
	evenShare := float64(total) / float64(poolSize)
	switch played := float64(matches); {
	case played >= evenShare*1.5:
		return Preferred
	case played < evenShare*0.5:
		return Avoided
	default:
		return Neutral
	}
}
