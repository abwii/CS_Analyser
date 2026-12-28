package teams

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const inviteTTL = 7 * 24 * time.Hour

type Member struct {
	PlayerID string `json:"playerId"`
	// Name is the last one seen in a demo, empty when there is none.
	Name string `json:"name"`
	// Role is null for someone who is only in the roster.
	Role *access.Role `json:"role"`
}

// NewMembersHandler lists who plays in a team and who can open it.
func NewMembersHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(
			r.Context(),
			`SELECT tm.steamid::text, coalesce((
				SELECT p.value ->> 'name'
				FROM demos d
				CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
				WHERE d.players @> jsonb_build_array(jsonb_build_object('steamid', tm.steamid))
					AND (p.value ->> 'steamid')::bigint = tm.steamid
				ORDER BY d.played_at DESC
				LIMIT 1
			), ''), tm.role
			FROM team_members tm
			WHERE tm.team_id = $1::bigint
			ORDER BY tm.role IS NULL, tm.id`,
			r.PathValue("id"),
		)
		members := []Member{}
		if err == nil {
			members, err = pgx.AppendRows(members, rows, pgx.RowToStructByPos[Member])
		}
		if err != nil {
			fail(w, "failed to load members", err)
			return
		}
		writeJSON(w, members)
	}
}

// NewSetRoleHandler changes what a member can do. Their role comes from an
// invitation first: this never opens a team to someone who did not join it.
func NewSetRoleHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Role access.Role `json:"role"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || !input.Role.Valid() {
			http.Error(w, "role must be captain, coach or player", http.StatusBadRequest)
			return
		}
		updateMember(w, r, pool, &input.Role)
	}
}

// NewLeaveHandler closes the team to a member, who stays in the roster.
// Anyone can leave; only captains and coaches can remove someone else.
func NewLeaveHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		updateMember(w, r, pool, nil)
	}
}

var (
	errMemberNotFound = errors.New("member not found")
	errLastCaptain    = errors.New("a team needs at least one captain")
	errNotAllowed     = errors.New("only captains and coaches can do this")
)

func updateMember(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, role *access.Role) {
	ctx := r.Context()
	teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "invalid team id", http.StatusBadRequest)
		return
	}
	steamID, err := strconv.ParseInt(r.PathValue("playerId"), 10, 64)
	if err != nil {
		http.Error(w, "invalid player id", http.StatusBadRequest)
		return
	}

	viewer := access.FromContext(ctx)
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Locking the team keeps two captains from leaving at the same time.
		if _, err := tx.Exec(ctx, "SELECT 1 FROM teams WHERE id = $1 FOR UPDATE", teamID); err != nil {
			return err
		}
		var current, own *access.Role
		var otherCaptains bool
		if err := tx.QueryRow(
			ctx,
			`SELECT (SELECT role FROM team_members WHERE team_id = $1 AND steamid = $2),
				(SELECT role FROM team_members WHERE team_id = $1 AND steamid = $3),
				EXISTS (SELECT 1 FROM team_members WHERE team_id = $1 AND steamid <> $2 AND role = 'captain')`,
			teamID, steamID, viewer.SteamID,
		).Scan(&current, &own, &otherCaptains); err != nil {
			return err
		}
		if current == nil {
			return errMemberNotFound
		}
		leaving := role == nil && steamID == viewer.SteamID
		if !viewer.Admin && !leaving && (own == nil || !own.CanManage() || (*current == access.Captain && *own != access.Captain)) {
			return errNotAllowed
		}
		// A coach cannot make captains either: it would lead to the same.
		if !viewer.Admin && role != nil && *role == access.Captain && *own != access.Captain {
			return errNotAllowed
		}
		if *current == access.Captain && !otherCaptains && !viewer.Admin && (role == nil || *role != access.Captain) {
			return errLastCaptain
		}
		_, err := tx.Exec(ctx, "UPDATE team_members SET role = $3 WHERE team_id = $1 AND steamid = $2", teamID, steamID, role)
		return err
	})
	switch {
	case errors.Is(err, errMemberNotFound):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, errNotAllowed):
		http.Error(w, err.Error(), http.StatusForbidden)
	case errors.Is(err, errLastCaptain):
		http.Error(w, err.Error(), http.StatusConflict)
	case err != nil:
		fail(w, "failed to update member", err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

type Invite struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// NewInviteHandler makes a link that lets whoever opens it join the team. It
// can be used several times until it expires, so that one is enough for a
// whole roster.
func NewInviteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		var input struct {
			Role access.Role `json:"role"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || !input.Role.Valid() {
			http.Error(w, "role must be captain, coach or player", http.StatusBadRequest)
			return
		}
		own, err := access.TeamRole(ctx, pool, access.FromContext(ctx), teamID)
		if err != nil {
			fail(w, "failed to create invitation", err)
			return
		}
		if input.Role == access.Captain && own != access.Captain {
			http.Error(w, "only a captain can invite another captain", http.StatusForbidden)
			return
		}

		secret := make([]byte, 24)
		if _, err := rand.Read(secret); err != nil {
			fail(w, "failed to create invitation", err)
			return
		}
		invite := Invite{Token: base64.RawURLEncoding.EncodeToString(secret), ExpiresAt: time.Now().Add(inviteTTL)}
		tag, err := pool.Exec(
			ctx,
			`INSERT INTO team_invites (token_hash, team_id, role, expires_at)
			SELECT $1, id, $3, $4 FROM teams WHERE id = $2 AND owner_team_id IS NULL`,
			hashToken(invite.Token), teamID, input.Role, invite.ExpiresAt,
		)
		if err != nil {
			fail(w, "failed to create invitation", err)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "nobody can join an opponent", http.StatusBadRequest)
			return
		}
		writeJSON(w, invite)
	}
}

type JoinedTeam struct {
	ID   string      `json:"id"`
	Name string      `json:"name"`
	Role access.Role `json:"role"`
}

// NewJoinHandler accepts an invitation. It never lowers the role of someone
// who is already in the team.
func NewJoinHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		if viewer.SteamID == 0 {
			http.Error(w, "sign in with Steam to join a team", http.StatusForbidden)
			return
		}
		var team JoinedTeam
		err := pool.QueryRow(
			r.Context(),
			`WITH invite AS (
				SELECT team_id, role FROM team_invites WHERE token_hash = $1 AND expires_at > now()
			), member AS (
				INSERT INTO team_members (team_id, steamid, role)
				SELECT team_id, $2, role FROM invite
				ON CONFLICT (team_id, steamid) DO UPDATE SET role = CASE
					WHEN team_members.role = 'captain' OR EXCLUDED.role = 'captain' THEN 'captain'
					WHEN team_members.role = 'coach' OR EXCLUDED.role = 'coach' THEN 'coach'
					ELSE 'player'
				END
				RETURNING team_id, role
			)
			SELECT t.id::text, t.name, member.role FROM member JOIN teams t ON t.id = member.team_id`,
			hashToken(r.PathValue("token")), viewer.SteamID,
		).Scan(&team.ID, &team.Name, &team.Role)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "this invitation is invalid or has expired", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to join team", err)
			return
		}
		writeJSON(w, team)
	}
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
