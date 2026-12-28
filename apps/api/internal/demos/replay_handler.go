package demos

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/radar"
)

// groundCell is the size, in game units, of the squares that draw the shape of
// a map without a radar image.
const groundCell = 64

type ObjectReader interface {
	GetObject(ctx context.Context, input *s3.GetObjectInput, opts ...func(*s3.Options)) (*s3.GetObjectOutput, error)
}

type ReplayPlayer struct {
	SteamID string `json:"steamid"`
	Name    string `json:"name"`
}

// Replay is what does not change from one round to the next.
type Replay struct {
	Map       radar.Map      `json:"map"`
	PlayedAt  time.Time      `json:"playedAt"`
	MatchType string         `json:"matchType"`
	Players   []ReplayPlayer `json:"players"`
	Rounds    []Round        `json:"rounds"`
	// Available is false for a demo parsed before replays existed.
	Available bool `json:"available"`
	// Ground lists where players walked, as x, y and z, when the map has no
	// radar image to draw.
	Ground [][3]int `json:"ground"`
}

func NewReplayHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		replay, err := loadReplay(r.Context(), pool, demoID, publicBaseURL)
		if err != nil {
			log.Printf("failed to load replay: %v", err)
			http.Error(w, "failed to load replay", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(replay); err != nil {
			log.Printf("failed to write replay response: %v", err)
		}
	}
}

func loadReplay(ctx context.Context, pool *pgxpool.Pool, demoID int64, publicBaseURL string) (Replay, error) {
	replay := Replay{Ground: [][3]int{}}
	var mapName string
	var players []byte
	err := pool.QueryRow(
		ctx,
		`SELECT coalesce(map_name, ''), played_at, match_type, replay_key IS NOT NULL,
			(SELECT coalesce(json_agg(json_build_object('steamid', p->>'steamid', 'name', p->>'name')), '[]')
			FROM jsonb_array_elements(players::jsonb) p)
		FROM demos WHERE id = $1`,
		demoID,
	).Scan(&mapName, &replay.PlayedAt, &replay.MatchType, &replay.Available, &players)
	if err != nil {
		return Replay{}, err
	}
	if err := json.Unmarshal(players, &replay.Players); err != nil {
		return Replay{}, err
	}
	if replay.Rounds, err = loadRounds(ctx, pool, demoID); err != nil {
		return Replay{}, err
	}
	if replay.Map, err = radar.Load(ctx, pool, mapName, publicBaseURL); err != nil {
		return Replay{}, err
	}
	if replay.Map.ImageURL == "" || replay.Map.Bounds == nil {
		if replay.Ground, err = loadGround(ctx, pool, demoID); err != nil {
			return Replay{}, err
		}
	}
	return replay, nil
}

func loadGround(ctx context.Context, pool *pgxpool.Pool, demoID int64) ([][3]int, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT DISTINCT (round(x / $2) * $2)::int, (round(y / $2) * $2)::int, (round(z / $2) * $2)::int
		FROM player_positions WHERE demo_id = $1`,
		demoID, float64(groundCell),
	)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([][3]int{}, rows, func(row pgx.CollectableRow) ([3]int, error) {
		var cell [3]int
		err := row.Scan(&cell[0], &cell[1], &cell[2])
		return cell, err
	})
}

// NewRoundReplayHandler serves one round of a replay file. The worker already
// compressed it, so it goes to the browser as it is stored.
func NewRoundReplayHandler(pool *pgxpool.Pool, storage ObjectReader) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		number, err := strconv.ParseInt(r.PathValue("round"), 10, 32)
		if err != nil {
			http.Error(w, "invalid round", http.StatusBadRequest)
			return
		}

		var bucket, key string
		var offset, length int
		err = pool.QueryRow(
			r.Context(),
			`SELECT d.s3_bucket, d.replay_key, dr.replay_offset, dr.replay_length
			FROM demos d
			JOIN demo_rounds dr ON dr.demo_id = d.id
			WHERE d.id = $1 AND dr.round = $2 AND d.replay_key IS NOT NULL AND dr.replay_length IS NOT NULL`,
			demoID, number,
		).Scan(&bucket, &key, &offset, &length)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "this round has no replay", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to locate replay: %v", err)
			http.Error(w, "failed to load replay", http.StatusInternalServerError)
			return
		}

		object, err := storage.GetObject(r.Context(), &s3.GetObjectInput{
			Bucket: aws.String(bucket),
			Key:    aws.String(key),
			Range:  aws.String(fmt.Sprintf("bytes=%d-%d", offset, offset+length-1)),
		})
		if err != nil {
			log.Printf("failed to read replay %s/%s: %v", bucket, key, err)
			http.Error(w, "failed to load replay", http.StatusInternalServerError)
			return
		}
		defer object.Body.Close()

		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Content-Length", strconv.Itoa(length))
		if _, err := io.Copy(w, object.Body); err != nil {
			log.Printf("failed to send replay: %v", err)
		}
	}
}
