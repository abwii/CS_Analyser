// Package personal gives people their data, and erases it when they ask.
package personal

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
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

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

// eraseTimeout leaves room for hundreds of demos. The work goes on when the
// person closes the page.
const eraseTimeout = 10 * time.Minute

type Storage interface {
	GetObject(ctx context.Context, params *s3.GetObjectInput, optFns ...func(*s3.Options)) (*s3.GetObjectOutput, error)
	PutObject(ctx context.Context, params *s3.PutObjectInput, optFns ...func(*s3.Options)) (*s3.PutObjectOutput, error)
	DeleteObject(ctx context.Context, params *s3.DeleteObjectInput, optFns ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
}

type Handler struct {
	Pool    *pgxpool.Pool
	Storage Storage
	// ForgetUploads gives up the demos someone is still sending.
	ForgetUploads func(ctx context.Context, steamID int64) error
	// ForgetCaches drops the pages about someone. They would go within an hour.
	ForgetCaches func(ctx context.Context, steamID int64) error
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

// signedIn returns the SteamID of the viewer. An administrator without Steam
// is not in any demo.
func signedIn(w http.ResponseWriter, r *http.Request) (int64, bool) {
	steamID := access.FromContext(r.Context()).SteamID
	if steamID == 0 {
		http.Error(w, "sign in with Steam first", http.StatusForbidden)
	}
	return steamID, steamID != 0
}

// Erase removes the account of the viewer, and puts a number in their place in
// the demos of others. It can be called again when it stopped halfway.
func (h Handler) Erase(w http.ResponseWriter, r *http.Request) {
	steamID, ok := signedIn(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), eraseTimeout)
	defer cancel()
	if err := h.erase(ctx, steamID); err != nil {
		fail(w, "not everything could be erased, try again", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Restore lets the viewer appear again in the demos sent from now on.
func (h Handler) Restore(w http.ResponseWriter, r *http.Request) {
	steamID, ok := signedIn(w, r)
	if !ok {
		return
	}
	if _, err := h.Pool.Exec(r.Context(), "DELETE FROM erased_players WHERE digest = player_digest($1)", steamID); err != nil {
		fail(w, "failed to update account", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h Handler) erase(ctx context.Context, steamID int64) error {
	// First, so that a demo processed in the meantime is already covered.
	var alias int64
	if err := h.Pool.QueryRow(
		ctx,
		`WITH added AS (INSERT INTO erased_players (digest) VALUES (player_digest($1)) ON CONFLICT DO NOTHING RETURNING alias)
		SELECT alias FROM added UNION ALL SELECT alias FROM erased_players WHERE digest = player_digest($1)`,
		steamID,
	).Scan(&alias); err != nil {
		return err
	}
	if err := h.ForgetUploads(ctx, steamID); err != nil {
		return err
	}
	if err := h.eraseAccount(ctx, steamID, alias); err != nil {
		return err
	}
	rows, err := h.Pool.Query(
		ctx,
		`SELECT id FROM demos WHERE players @> jsonb_build_array(jsonb_build_object('steamid', $1::bigint))
		UNION SELECT demo_id FROM player_stats WHERE steamid = $1`,
		steamID,
	)
	if err != nil {
		return err
	}
	demos, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return err
	}
	var failures []error
	for _, demoID := range demos {
		if err := h.eraseFromDemo(ctx, demoID, steamID, alias); err != nil {
			failures = append(failures, fmt.Errorf("demo %d: %w", demoID, err))
		}
	}
	return errors.Join(append(failures, h.ForgetCaches(ctx, steamID))...)
}

// eraseAccount hands the teams that lose their only captain to someone else, or
// deletes them when nobody is left.
func (h Handler) eraseAccount(ctx context.Context, steamID, alias int64) error {
	return pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		// Locked in the same order as when members leave: the team first.
		if _, err := tx.Exec(
			ctx, "SELECT 1 FROM teams WHERE id IN (SELECT team_id FROM team_members WHERE steamid = $1) ORDER BY id FOR UPDATE", steamID,
		); err != nil {
			return err
		}
		for _, query := range []string{
			`UPDATE team_members m SET role = 'captain'
			FROM (
				SELECT DISTINCT ON (next.team_id) next.id FROM team_members own
				JOIN team_members next ON next.team_id = own.team_id AND next.steamid <> own.steamid AND next.role IS NOT NULL
				WHERE own.steamid = $1 AND own.role = 'captain'
					AND NOT EXISTS (SELECT 1 FROM team_members c WHERE c.team_id = own.team_id AND c.steamid <> $1 AND c.role = 'captain')
				ORDER BY next.team_id, next.role = 'coach' DESC, next.created_at, next.id
			) heir WHERE m.id = heir.id`,
			`DELETE FROM teams t WHERE EXISTS (SELECT 1 FROM team_members WHERE team_id = t.id AND steamid = $1 AND role IS NOT NULL)
				AND NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = t.id AND steamid <> $1 AND role IS NOT NULL)`,
			"DELETE FROM goals WHERE steamid = $1",
			"DELETE FROM player_settings WHERE steamid = $1",
			"DELETE FROM practice_presence WHERE steamid = $1",
			"DELETE FROM upload_tokens WHERE steamid = $1",
			"DELETE FROM review_notes WHERE author_steamid = $1",
			`UPDATE strats SET roles = replace(roles::text, '"' || $1::bigint || '"', '""')::jsonb WHERE roles::text LIKE '%"' || $1::bigint || '"%'`,
		} {
			if _, err := tx.Exec(ctx, query, steamID); err != nil {
				return err
			}
		}
		for _, query := range []string{
			"UPDATE review_notes SET player_steamid = $2 WHERE player_steamid = $1",
			// The place in the roster is what tells which team played a demo.
			"UPDATE team_members SET steamid = $2, role = NULL WHERE steamid = $1",
		} {
			if _, err := tx.Exec(ctx, query, steamID, alias); err != nil {
				return err
			}
		}
		return nil
	})
}

type round struct {
	number, offset, length int
}

// eraseFromDemo also removes the original file, which cannot be changed. The
// demo can no longer be processed again, but its stats and replay stay.
func (h Handler) eraseFromDemo(ctx context.Context, demoID, steamID, alias int64) error {
	var bucket, key string
	var replayKey *string
	var renamed string
	err := pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT s3_bucket, s3_key, replay_key FROM demos WHERE id = $1 FOR UPDATE", demoID).Scan(&bucket, &key, &replayKey); err != nil {
			return err
		}
		if replayKey != nil {
			var err error
			if renamed, err = h.renameInReplay(ctx, tx, demoID, bucket, *replayKey, steamID, alias); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, "SELECT replace_player($1, $2, $3)", demoID, steamID, alias); err != nil {
			return err
		}
		if _, err := h.Storage.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)}); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "UPDATE demos SET file_deleted_at = coalesce(file_deleted_at, now()) WHERE id = $1", demoID)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if replayKey != nil && *replayKey != renamed {
		// Two recordings of the same match can have the same replay.
		var shared bool
		if err := h.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM demos WHERE replay_key = $1)", *replayKey).Scan(&shared); err != nil || shared {
			return err
		}
		if _, err := h.Storage.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: replayKey}); err != nil {
			return fmt.Errorf("the replay %s has to be deleted by hand: %w", *replayKey, err)
		}
	}
	return nil
}

// renameInReplay stores a copy of the replay without the player. Each round is
// compressed on its own, so their places in the file move.
func (h Handler) renameInReplay(ctx context.Context, tx pgx.Tx, demoID int64, bucket, key string, steamID, alias int64) (string, error) {
	object, err := h.Storage.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	if err != nil {
		return "", err
	}
	defer func() { _ = object.Body.Close() }()
	content, err := io.ReadAll(object.Body)
	if err != nil {
		return "", err
	}
	rows, err := tx.Query(
		ctx, "SELECT round, replay_offset, replay_length FROM demo_rounds WHERE demo_id = $1 AND replay_length IS NOT NULL ORDER BY replay_offset", demoID,
	)
	if err != nil {
		return "", err
	}
	rounds, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (round, error) {
		var r round
		err := row.Scan(&r.number, &r.offset, &r.length)
		return r, err
	})
	if err != nil {
		return "", err
	}
	old, replacement := []byte(strconv.Quote(strconv.FormatInt(steamID, 10))), []byte(strconv.Quote(strconv.FormatInt(alias, 10)))
	var renamed bytes.Buffer
	for _, r := range rounds {
		if r.offset < 0 || r.offset+r.length > len(content) {
			return "", fmt.Errorf("round %d is outside the replay", r.number)
		}
		plain, err := gunzip(content[r.offset : r.offset+r.length])
		if err != nil {
			return "", err
		}
		start := renamed.Len()
		if err := gzipTo(&renamed, bytes.ReplaceAll(plain, old, replacement)); err != nil {
			return "", err
		}
		if _, err := tx.Exec(
			ctx, "UPDATE demo_rounds SET replay_offset = $3, replay_length = $4 WHERE demo_id = $1 AND round = $2",
			demoID, r.number, start, renamed.Len()-start,
		); err != nil {
			return "", err
		}
	}
	sum := sha256.Sum256(renamed.Bytes())
	newKey := "replays/" + hex.EncodeToString(sum[:])
	if _, err := h.Storage.PutObject(ctx, &s3.PutObjectInput{Bucket: aws.String(bucket), Key: aws.String(newKey), Body: bytes.NewReader(renamed.Bytes())}); err != nil {
		return "", err
	}
	_, err = tx.Exec(ctx, "UPDATE demos SET replay_key = $2 WHERE id = $1", demoID, newKey)
	return newKey, err
}

func gunzip(content []byte) ([]byte, error) {
	reader, err := gzip.NewReader(bytes.NewReader(content))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(reader)
}

func gzipTo(w io.Writer, content []byte) error {
	writer, err := gzip.NewWriterLevel(w, gzip.BestCompression)
	if err != nil {
		return err
	}
	if _, err := writer.Write(content); err != nil {
		return err
	}
	return writer.Close()
}
