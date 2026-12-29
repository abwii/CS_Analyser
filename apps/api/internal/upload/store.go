package upload

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Upload is a demo file sent for parsing, with what the file does not say.
type Upload struct {
	Bucket    string
	Key       string
	FileName  string
	PlayedAt  time.Time
	MatchType string
	// TeamID is the team that will see the demo, or an opponent it follows.
	// Null for administrators only.
	TeamID *int64
	// SeasonID is one of the seasons of that team, or empty.
	SeasonID string
}

// Recorder keeps track of the files sent, so that their progress can be shown.
type Recorder interface {
	Record(ctx context.Context, upload Upload) error
}

type Store struct {
	Pool *pgxpool.Pool
}

func (s Store) Record(ctx context.Context, upload Upload) error {
	return record(ctx, s.Pool, upload)
}

// execer is a pool, or one of its connections.
type execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func record(ctx context.Context, db execer, upload Upload) error {
	_, err := db.Exec(
		ctx,
		`INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, played_at, match_type, team_id, season_id)
		SELECT $1, $2, $3, $4, $5, own.id, (SELECT s.id FROM seasons s WHERE s.id::text = $7 AND s.team_id = own.id)
		FROM (SELECT (SELECT coalesce(owner_team_id, id) FROM teams WHERE id = $6) AS id) own
		ON CONFLICT (s3_bucket, s3_key) DO NOTHING`,
		upload.Bucket, upload.Key, upload.FileName, upload.PlayedAt, upload.MatchType, upload.TeamID, upload.SeasonID,
	)
	return err
}
