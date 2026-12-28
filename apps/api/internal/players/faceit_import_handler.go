package players

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/faceit"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
)

const faceitDemoImportTimeout = 2 * time.Minute

var ErrNoDemoAvailable = errors.New("faceit did not expose a downloadable demo for this match")

// NewFaceitImportHandler downloads a FACEIT match's demo - when FACEIT
// exposes a direct URL for it, which it often does not for regular
// matchmaking matches (see the comment on NewRecentMatchesHandler) - and
// feeds it into the same S3 + SQS pipeline as a manual upload, so the Rust
// worker picks it up exactly the same way and the existing demo-processed
// notification stream covers it too.
func NewFaceitImportHandler(faceitClient *faceit.Client, uploadHandler *upload.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			TeamID string `json:"teamId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil && !errors.Is(err, io.EOF) {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		teamID, ok := uploadHandler.AuthorizeTeam(w, r, input.TeamID)
		if !ok {
			return
		}
		matchID := r.PathValue("matchId")
		if matchID == "" {
			http.Error(w, "missing match id", http.StatusBadRequest)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), faceitDemoImportTimeout)
		defer cancel()

		details, err := faceitClient.GetMatch(ctx, matchID)
		if err != nil {
			log.Printf("failed to fetch faceit match %s: %v", matchID, err)
			http.Error(w, "failed to fetch match details", http.StatusBadGateway)
			return
		}

		demoURL, err := demoURLFromMatch(details)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}

		msg, err := downloadAndPublishDemo(ctx, uploadHandler, demoURL, matchID, playedAt(details), teamID)
		if err != nil {
			log.Printf("failed to import faceit demo for match %s: %v", matchID, err)
			http.Error(w, "failed to import demo", http.StatusInternalServerError)
			return
		}

		writeJSON(w, msg)
	}
}

// playedAt falls back to now when FACEIT gives no date.
func playedAt(details *faceit.MatchDetails) time.Time {
	if details.StartedAt == 0 {
		return time.Now()
	}
	return time.Unix(details.StartedAt, 0)
}

func demoURLFromMatch(details *faceit.MatchDetails) (string, error) {
	if details == nil || len(details.DemoURL) == 0 {
		return "", ErrNoDemoAvailable
	}
	return details.DemoURL[0], nil
}

func downloadAndPublishDemo(ctx context.Context, uploadHandler *upload.Handler, demoURL, matchID string, playedAt time.Time, teamID *int64) (upload.Message, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, demoURL, nil)
	if err != nil {
		return upload.Message{}, fmt.Errorf("building demo download request: %w", err)
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return upload.Message{}, fmt.Errorf("downloading demo: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return upload.Message{}, fmt.Errorf("downloading demo: unexpected status %d", resp.StatusCode)
	}

	key, err := upload.GenerateKey(fmt.Sprintf("faceit-%s.dem", matchID))
	if err != nil {
		return upload.Message{}, fmt.Errorf("generating object key: %w", err)
	}

	return uploadHandler.PublishForParsing(ctx, upload.Upload{
		Key:       key,
		FileName:  fmt.Sprintf("FACEIT match %s", matchID),
		PlayedAt:  playedAt,
		MatchType: matchtype.Matchmaking,
		TeamID:    teamID,
	}, resp.Body)
}
