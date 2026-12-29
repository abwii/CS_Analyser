package discord

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const maxBodySize = 4 << 10

// Settings are what the captain chose. The address itself is never sent back.
type Settings struct {
	Configured bool `json:"configured"`
	// Refused tells that Discord no longer accepts the address.
	Refused bool `json:"refused"`
	Demos   bool `json:"demos"`
	Matches bool `json:"matches"`
	Notes   bool `json:"notes"`
}

type input struct {
	// WebhookURL is empty to keep the one already there.
	WebhookURL string `json:"webhookUrl"`
	Demos      bool   `json:"demos"`
	Matches    bool   `json:"matches"`
	Notes      bool   `json:"notes"`
}

// Handler lets the captain of a team set its messages.
type Handler struct {
	pool   *pgxpool.Pool
	sender sender
}

func NewHandler(pool *pgxpool.Pool) Handler { return Handler{pool, newSender()} }

// Captain only lets through the captain of a team, not of an opponent it
// follows.
func (h Handler) Captain(next func(http.ResponseWriter, *http.Request, int64)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		role, err := access.TeamRole(r.Context(), h.pool, access.FromContext(r.Context()), teamID)
		var own bool
		if err == nil {
			err = h.pool.QueryRow(r.Context(), "SELECT owner_team_id IS NULL FROM teams WHERE id = $1", teamID).Scan(&own)
		}
		switch {
		case errors.Is(err, access.ErrNoAccess) || errors.Is(err, pgx.ErrNoRows) || (err == nil && !own):
			http.Error(w, "team not found", http.StatusNotFound)
		case err != nil:
			fail(w, "failed to check access", err)
		case role != access.Captain:
			http.Error(w, "only the captain can do this", http.StatusForbidden)
		default:
			next(w, r, teamID)
		}
	}
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request, teamID int64) {
	settings := Settings{Demos: true, Matches: true, Notes: true}
	err := h.pool.QueryRow(
		r.Context(), "SELECT true, refused, demos, matches, notes FROM team_discord WHERE team_id = $1", teamID,
	).Scan(&settings.Configured, &settings.Refused, &settings.Demos, &settings.Matches, &settings.Notes)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		fail(w, "failed to load the messages", err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(settings); err != nil {
		log.Printf("failed to write the messages of a team: %v", err)
	}
}

func (h Handler) Save(w http.ResponseWriter, r *http.Request, teamID int64) {
	var wanted input
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&wanted); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if wanted.WebhookURL == "" {
		tag, err := h.pool.Exec(
			r.Context(), "UPDATE team_discord SET demos = $2, matches = $3, notes = $4 WHERE team_id = $1", teamID, wanted.Demos, wanted.Matches, wanted.Notes,
		)
		switch {
		case err != nil:
			fail(w, "failed to save the messages", err)
		case tag.RowsAffected() == 0:
			http.Error(w, "the address of the webhook is required", http.StatusBadRequest)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
		return
	}
	webhook, err := parseWebhook(wanted.WebhookURL)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if _, err := h.pool.Exec(
		r.Context(),
		`INSERT INTO team_discord (team_id, webhook_url, demos, matches, notes) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (team_id) DO UPDATE SET webhook_url = excluded.webhook_url, demos = excluded.demos, matches = excluded.matches,
			notes = excluded.notes, refused = false, since = now()`,
		teamID, webhook, wanted.Demos, wanted.Matches, wanted.Notes,
	); err != nil {
		fail(w, "failed to save the messages", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request, teamID int64) {
	if _, err := h.pool.Exec(r.Context(), "DELETE FROM team_discord WHERE team_id = $1", teamID); err != nil {
		fail(w, "failed to remove the messages", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Test sends a message at once, to see that the channel is the right one.
func (h Handler) Test(w http.ResponseWriter, r *http.Request, teamID int64) {
	var webhook, team string
	err := h.pool.QueryRow(
		r.Context(), "SELECT d.webhook_url, t.name FROM team_discord d JOIN teams t ON t.id = d.team_id WHERE d.team_id = $1", teamID,
	).Scan(&webhook, &team)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "set the address of a webhook first", http.StatusBadRequest)
		return
	}
	if err != nil {
		fail(w, "failed to load the messages", err)
		return
	}
	sendErr := h.sender.send(r.Context(), webhook, "The messages of **"+plain(team)+"** will show up here.")
	if sendErr == nil || errors.Is(sendErr, errRefused) {
		if _, err := h.pool.Exec(
			r.Context(), "UPDATE team_discord SET refused = $3 WHERE team_id = $1 AND webhook_url = $2", teamID, webhook, sendErr != nil,
		); err != nil {
			fail(w, "failed to save the result", err)
			return
		}
	}
	if sendErr != nil {
		http.Error(w, sendErr.Error(), http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}
