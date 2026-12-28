package upload

import (
	"context"
	"time"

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
}

// Recorder keeps track of the files sent, so that their progress can be shown.
type Recorder interface {
	Record(ctx context.Context, upload Upload) error
}

type Store struct {
	Pool *pgxpool.Pool
}

func (s Store) Record(ctx context.Context, upload Upload) error {
	_, err := s.Pool.Exec(
		ctx,
		"INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, played_at, match_type, team_id) VALUES ($1, $2, $3, $4, $5, (SELECT coalesce(owner_team_id, id) FROM teams WHERE id = $6))",
		upload.Bucket, upload.Key, upload.FileName, upload.PlayedAt, upload.MatchType, upload.TeamID,
	)
	return err
}
