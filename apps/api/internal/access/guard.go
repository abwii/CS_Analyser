package access

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Role is what someone can do in a team.
type Role string

const (
	Captain Role = "captain"
	Coach   Role = "coach"
	Player  Role = "player"
	// Visitor is anyone looking at the example team. Nobody is given this role.
	Visitor Role = "visitor"
)

func (r Role) Valid() bool {
	return r == Captain || r == Coach || r == Player
}

func (r Role) CanManage() bool {
	return r == Captain || r == Coach
}

var ErrNoAccess = errors.New("no access")

// Querier is a pool, a connection or a transaction.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// TeamRole returns what the viewer can do with a team, or with the team that
// follows it when it is an opponent. It fails with ErrNoAccess when they
// cannot see it, whether it exists or not.
func TeamRole(ctx context.Context, db Querier, viewer Viewer, teamID int64) (Role, error) {
	var role Role
	err := db.QueryRow(
		ctx,
		`SELECT CASE WHEN $3 THEN 'captain' ELSE coalesce(tm.role, 'visitor') END
		FROM teams t
		JOIN teams space ON space.id = coalesce(t.owner_team_id, t.id)
		LEFT JOIN team_members tm ON tm.team_id = space.id AND tm.steamid = $2
		WHERE t.id = $1 AND ($3 OR tm.role IS NOT NULL OR space.example)`,
		teamID, viewer.SteamID, viewer.Admin,
	).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNoAccess
	}
	return role, err
}

// Guard refuses requests on things the viewer cannot see or change. What they
// cannot see is reported as missing, so that its existence does not leak.
type Guard struct {
	Pool *pgxpool.Pool
}

// SignedIn asks for any valid account.
func (g Guard) SignedIn(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !FromContext(r.Context()).SignedIn() {
			http.Error(w, "sign in first", http.StatusUnauthorized)
			return
		}
		next(w, r)
	})
}

// ReadTeam asks for a role in the team named by the id of the path.
func (g Guard) ReadTeam(next http.HandlerFunc) http.Handler {
	return g.team(next, false)
}

// ManageTeam asks for a role that can change the team.
func (g Guard) ManageTeam(next http.HandlerFunc) http.Handler {
	return g.team(next, true)
}

func (g Guard) team(next http.HandlerFunc, manage bool) http.Handler {
	return g.SignedIn(func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		role, err := TeamRole(r.Context(), g.Pool, FromContext(r.Context()), teamID)
		switch {
		case errors.Is(err, ErrNoAccess):
			http.Error(w, "team not found", http.StatusNotFound)
		case err != nil:
			log.Printf("failed to check team access: %v", err)
			http.Error(w, "failed to check access", http.StatusInternalServerError)
		case manage && !role.CanManage():
			http.Error(w, "only captains and coaches can do this", http.StatusForbidden)
		// Some things that every member may do are more than reading.
		case role == Visitor && r.Method != http.MethodGet:
			http.Error(w, "the example team cannot be changed", http.StatusForbidden)
		default:
			next(w, r)
		}
	})
}

// ReadDemo asks for a team that can see the demo named by the id of the path.
func (g Guard) ReadDemo(next http.HandlerFunc) http.Handler {
	return g.demo(next, false)
}

// ManageDemo asks for a role that can change it.
func (g Guard) ManageDemo(next http.HandlerFunc) http.Handler {
	return g.demo(next, true)
}

func (g Guard) demo(next http.HandlerFunc, manage bool) http.Handler {
	return g.SignedIn(func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		viewer := FromContext(r.Context())
		var visible, manageable bool
		err = g.Pool.QueryRow(
			r.Context(),
			`SELECT can_see_demo(id, $2), $2::bigint IS NULL OR EXISTS (
				SELECT 1
				FROM demo_access da
				JOIN team_members tm ON tm.team_id = da.team_id
				WHERE da.demo_id = demos.id AND tm.steamid = $2 AND tm.role IN ('captain', 'coach')
			)
			FROM demos WHERE id = $1`,
			demoID, viewer.DemoFilter(),
		).Scan(&visible, &manageable)
		switch {
		case errors.Is(err, pgx.ErrNoRows) || (err == nil && !visible):
			http.Error(w, "demo not found", http.StatusNotFound)
		case err != nil:
			log.Printf("failed to check demo access: %v", err)
			http.Error(w, "failed to check access", http.StatusInternalServerError)
		case manage && !manageable:
			http.Error(w, "only captains and coaches can do this", http.StatusForbidden)
		default:
			next(w, r)
		}
	})
}

// ReadPlayer lets through the player themselves, people who can see at least
// one of their demos, and everyone if the player made their profile public.
// The handler must only use the demos that PlayerDemoFilter allows.
func (g Guard) ReadPlayer(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}
		ctx := r.Context()
		viewer := FromContext(ctx)
		if viewer.Admin || viewer.SteamID == steamID {
			next(w, r)
			return
		}

		var public, shared bool
		if err := g.Pool.QueryRow(
			ctx,
			`SELECT EXISTS (SELECT 1 FROM player_settings WHERE steamid = $1 AND profile_public),
				EXISTS (SELECT 1 FROM player_stats WHERE steamid = $1 AND can_see_demo(demo_id, $2))`,
			steamID, viewer.SteamID,
		).Scan(&public, &shared); err != nil {
			log.Printf("failed to check player access: %v", err)
			http.Error(w, "failed to check access", http.StatusInternalServerError)
			return
		}
		switch {
		case public:
			next(w, r)
		case shared:
			next(w, r.WithContext(context.WithValue(ctx, playerFilterKey, viewer.SteamID)))
		default:
			// Same answer for an unknown player.
			http.Error(w, "this profile is private", http.StatusForbidden)
		}
	})
}

// PlayerDemoFilter is the second argument of can_see_demo for the demos of the
// player a request is about. Players see all of their own matches, and so do
// the visitors of a public profile.
func PlayerDemoFilter(ctx context.Context) *int64 {
	if steamID, limited := ctx.Value(playerFilterKey).(int64); limited {
		return &steamID
	}
	return nil
}
