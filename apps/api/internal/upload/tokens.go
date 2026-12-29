package upload

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

const (
	// tokenPrefix tells these tokens from the ones of a signed-in browser.
	tokenPrefix        = "csu_"
	maxTokens          = 10
	maxTokenNameLength = 60
)

type contextKey string

const destinationKey contextKey = "destination"

// Destination is where a token sends its demos, whatever the request says.
type Destination struct {
	TeamID    string `json:"teamId"`
	TeamName  string `json:"teamName"`
	MatchType string `json:"matchType"`
}

// Token is what is shown of a token once it is created.
type Token struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	TeamID     string     `json:"teamId"`
	TeamName   string     `json:"teamName"`
	MatchType  string     `json:"matchType"`
	CreatedAt  time.Time  `json:"createdAt"`
	LastUsedAt *time.Time `json:"lastUsedAt"`
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// Sender lets a request through for a signed-in viewer, or with a token that
// can only send demos.
func (p Parts) Sender(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !strings.HasPrefix(token, tokenPrefix) {
			if !access.FromContext(r.Context()).SignedIn() {
				http.Error(w, "sign in first", http.StatusUnauthorized)
				return
			}
			next(w, r)
			return
		}
		var steamID *int64
		var destination Destination
		err := p.Pool.QueryRow(
			r.Context(),
			`UPDATE upload_tokens k SET last_used_at = now() FROM teams t
			WHERE k.token_hash = $1 AND t.id = k.team_id
			RETURNING k.steamid, t.id::text, t.name, k.match_type`,
			hashToken(token),
		).Scan(&steamID, &destination.TeamID, &destination.TeamName, &destination.MatchType)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "this token was revoked", http.StatusUnauthorized)
			return
		}
		if err != nil {
			failPart(w, "failed to check the token", err)
			return
		}
		viewer := access.Viewer{Admin: steamID == nil}
		if steamID != nil {
			viewer.SteamID = *steamID
		}
		ctx := context.WithValue(access.WithViewer(r.Context(), viewer), destinationKey, destination)
		next(w, r.WithContext(ctx))
	})
}

// Destination tells what the token of the request is for.
func (p Parts) Destination(w http.ResponseWriter, r *http.Request) {
	destination, ok := r.Context().Value(destinationKey).(Destination)
	if !ok {
		http.Error(w, "only for a token that sends demos", http.StatusBadRequest)
		return
	}
	writePart(w, http.StatusOK, destination)
}

// applyDestination replaces what a token decides. Its program knows nothing of
// seasons: an official goes in the one of its date, the shortest if there are several.
func (p Parts) applyDestination(ctx context.Context, input *startInput) error {
	destination, ok := ctx.Value(destinationKey).(Destination)
	if !ok {
		return nil
	}
	input.TeamID, input.MatchType, input.SeasonID = destination.TeamID, destination.MatchType, ""
	if input.MatchType != matchtype.Official {
		return nil
	}
	err := p.Pool.QueryRow(
		ctx,
		`SELECT s.id::text FROM seasons s
		WHERE s.team_id = (SELECT coalesce(owner_team_id, id) FROM teams WHERE id::text = $1) AND $2::date BETWEEN s.starts_on AND s.ends_on
		ORDER BY s.ends_on - s.starts_on, s.id LIMIT 1`,
		input.TeamID, input.PlayedAt.Format(time.DateOnly),
	).Scan(&input.SeasonID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	return err
}

// ListTokens shows the tokens of the viewer.
func (p Parts) ListTokens(w http.ResponseWriter, r *http.Request) {
	rows, err := p.Pool.Query(
		r.Context(),
		`SELECT k.id::text, k.name, t.id::text, t.name, k.match_type, k.created_at, k.last_used_at
		FROM upload_tokens k JOIN teams t ON t.id = k.team_id
		WHERE k.steamid IS NOT DISTINCT FROM $1 ORDER BY k.id`,
		access.FromContext(r.Context()).DemoFilter(),
	)
	tokens := []Token{}
	if err == nil {
		tokens, err = pgx.AppendRows(tokens, rows, pgx.RowToStructByPos[Token])
	}
	if err != nil {
		failPart(w, "failed to load the tokens", err)
		return
	}
	writePart(w, http.StatusOK, tokens)
}

// CreateToken makes a token, and shows it this once.
func (p Parts) CreateToken(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Name      string `json:"name"`
		TeamID    string `json:"teamId"`
		MatchType string `json:"matchType"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxStartSize)).Decode(&input); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	switch {
	case input.Name == "" || utf8.RuneCountInString(input.Name) > maxTokenNameLength:
		http.Error(w, "the name takes 1 to 60 characters", http.StatusBadRequest)
		return
	case !matchtype.Valid(input.MatchType):
		http.Error(w, matchtype.ErrInvalid.Error(), http.StatusBadRequest)
		return
	case input.TeamID == "":
		http.Error(w, "choose the team these demos are for", http.StatusBadRequest)
		return
	}
	teamID, ok := p.AuthorizeTeam(w, r, input.TeamID)
	if !ok {
		return
	}
	random := make([]byte, 32)
	if _, err := rand.Read(random); err != nil {
		failPart(w, "failed to create the token", err)
		return
	}
	token := tokenPrefix + base64.RawURLEncoding.EncodeToString(random)
	created, err := p.Pool.Exec(
		r.Context(),
		`INSERT INTO upload_tokens (steamid, name, token_hash, team_id, match_type)
		SELECT $1::bigint, $2, $3, t.id, $5 FROM teams t
		WHERE t.id = $4 AND (SELECT count(*) FROM upload_tokens WHERE steamid IS NOT DISTINCT FROM $1::bigint) < $6`,
		access.FromContext(r.Context()).DemoFilter(), input.Name, hashToken(token), teamID, input.MatchType, maxTokens,
	)
	if err != nil {
		failPart(w, "failed to create the token", err)
		return
	}
	if created.RowsAffected() == 0 {
		http.Error(w, "revoke a computer first: there can be 10 of them", http.StatusConflict)
		return
	}
	writePart(w, http.StatusCreated, map[string]string{"token": token})
}

// DeleteToken revokes a token of the viewer. It stops working at once.
func (p Parts) DeleteToken(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "invalid token id", http.StatusBadRequest)
		return
	}
	deleted, err := p.Pool.Exec(
		r.Context(), "DELETE FROM upload_tokens WHERE id = $1 AND steamid IS NOT DISTINCT FROM $2",
		id, access.FromContext(r.Context()).DemoFilter(),
	)
	if err != nil {
		failPart(w, "failed to revoke the token", err)
		return
	}
	if deleted.RowsAffected() == 0 {
		http.Error(w, "token not found", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
