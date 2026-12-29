package discord

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	lookEvery = time.Minute
	// maxAttempts and retryAfter leave Discord time to come back.
	maxAttempts = 5
	retryAfter  = 10 * time.Minute
	// tooOld is when news of a demo is no longer news.
	tooOld = 48 * time.Hour
	// remindBefore is how long before a match its reminder is sent.
	remindBefore = 24 * time.Hour
	// notesHour is when the notes of the week are counted, on Monday, in UTC.
	notesHour = 17
	// maxPerLook keeps a team that adds many demos at once from filling its
	// channel, and from being refused by Discord.
	maxPerLook = 5
)

// Worker sends the messages. It is on its own: demos are processed by another
// program, which never waits for Discord.
type Worker struct {
	pool   *pgxpool.Pool
	sender sender
	webURL string
	now    func() time.Time
}

func NewWorker(pool *pgxpool.Pool, webBaseURL string) *Worker {
	return &Worker{pool: pool, sender: newSender(), webURL: webBaseURL, now: time.Now}
}

// Run looks for something to send until the context ends.
func (w *Worker) Run(ctx context.Context) {
	for {
		if err := w.look(ctx); err != nil && ctx.Err() == nil {
			log.Printf("failed to send the messages of the teams: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(lookEvery):
		}
	}
}

type channel struct {
	teamID                int64
	team                  string
	webhook               string
	demos, matches, notes bool
	since                 time.Time
}

// message is written only once it is known to be due.
type message struct {
	kind    string
	subject string
	write   func(context.Context) (string, error)
}

func (w *Worker) look(ctx context.Context) error {
	rows, err := w.pool.Query(
		ctx,
		`SELECT t.id, t.name, d.webhook_url, d.demos, d.matches, d.notes, d.since
		FROM team_discord d JOIN teams t ON t.id = d.team_id WHERE NOT d.refused ORDER BY t.id`,
	)
	if err != nil {
		return err
	}
	channels, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (channel, error) {
		var c channel
		err := row.Scan(&c.teamID, &c.team, &c.webhook, &c.demos, &c.matches, &c.notes, &c.since)
		return c, err
	})
	if err != nil {
		return err
	}
	var failures []error
	for _, c := range channels {
		// What fails for a team does not hold back the others.
		if err := w.serve(ctx, c); err != nil {
			failures = append(failures, fmt.Errorf("team %d: %w", c.teamID, err))
		}
	}
	return errors.Join(failures...)
}

func (w *Worker) serve(ctx context.Context, c channel) error {
	due := []message{}
	for _, source := range []struct {
		wanted bool
		find   func(context.Context, channel) ([]message, error)
	}{{c.demos, w.dueDemos}, {c.matches, w.dueMatches}, {c.notes, w.dueNotes}} {
		if !source.wanted {
			continue
		}
		found, err := source.find(ctx, c)
		if err != nil {
			return err
		}
		due = append(due, found...)
	}
	sent := 0
	for _, m := range due {
		if sent == maxPerLook {
			return nil
		}
		claimed, err := w.claim(ctx, c.teamID, m)
		if err != nil {
			return err
		}
		if !claimed {
			continue
		}
		text, err := m.write(ctx)
		if err != nil {
			return err
		}
		if err := w.sender.send(ctx, c.webhook, text); err != nil {
			if errors.Is(err, errRefused) {
				if _, saveErr := w.pool.Exec(ctx, "UPDATE team_discord SET refused = true WHERE team_id = $1 AND webhook_url = $2", c.teamID, c.webhook); saveErr != nil {
					return saveErr
				}
			}
			return err
		}
		sent++
		if _, err := w.pool.Exec(
			ctx, "UPDATE team_discord_messages SET sent_at = now() WHERE team_id = $1 AND kind = $2 AND subject = $3", c.teamID, m.kind, m.subject,
		); err != nil {
			return err
		}
	}
	return nil
}

// claim makes sure that a message is sent once, even with several servers. One
// that failed can be claimed again a little later.
func (w *Worker) claim(ctx context.Context, teamID int64, m message) (bool, error) {
	tag, err := w.pool.Exec(
		ctx,
		`INSERT INTO team_discord_messages AS m (team_id, kind, subject, tried_at) VALUES ($1, $2, $3, $4)
		ON CONFLICT (team_id, kind, subject) DO UPDATE SET attempts = m.attempts + 1, tried_at = excluded.tried_at
		WHERE m.sent_at IS NULL AND m.attempts < $5 AND m.tried_at <= $6`,
		teamID, m.kind, m.subject, w.now(), maxAttempts, w.now().Add(-retryAfter),
	)
	return err == nil && tag.RowsAffected() == 1, err
}

// dueDemos are those the team itself has access to, where it or one of its
// opponents played.
func (w *Worker) dueDemos(ctx context.Context, c channel) ([]message, error) {
	rows, err := w.pool.Query(
		ctx,
		`SELECT d.id, coalesce(d.map_name, ''),
			EXISTS (SELECT 1 FROM demo_team_affiliations a WHERE a.demo_id = d.id AND a.team_id = $1),
			coalesce((
				SELECT min(o.name) FROM demo_team_affiliations a JOIN teams o ON o.id = a.team_id
				WHERE a.demo_id = d.id AND o.owner_team_id = $1
			), '')
		FROM demo_access da JOIN demos d ON d.id = da.demo_id
		WHERE da.team_id = $1 AND da.created_at > greatest($2::timestamptz, $3::timestamptz)
			AND NOT EXISTS (SELECT 1 FROM team_discord_messages m WHERE m.team_id = $1 AND m.kind = 'demo' AND m.subject = d.id::text AND m.sent_at IS NOT NULL)
		ORDER BY d.id`,
		c.teamID, c.since, w.now().Add(-tooOld),
	)
	if err != nil {
		return nil, err
	}
	var (
		demoID   int64
		mapName  string
		ours     bool
		opponent string
		due      []message
	)
	_, err = pgx.ForEachRow(rows, []any{&demoID, &mapName, &ours, &opponent}, func() error {
		demoID, mapName, opponent, link := demoID, mapName, opponent, fmt.Sprintf("%s/demos/%d", w.webURL, demoID)
		switch {
		case ours:
			due = append(due, message{"demo", strconv.FormatInt(demoID, 10), func(ctx context.Context) (string, error) {
				data, err := matchdata.Load(ctx, w.pool, matchdata.Filter{TeamID: c.teamID, DemoID: demoID, Filter: demofilter.All()})
				if err != nil {
					return "", err
				}
				if len(data.Rounds) == 0 {
					return fmt.Sprintf("A demo on %s is ready.\n%s", mapLabel(mapName), link), nil
				}
				return matchText(c.team, opponent, data, link), nil
			}})
		case opponent != "":
			due = append(due, message{"demo", strconv.FormatInt(demoID, 10), func(context.Context) (string, error) {
				return opponentText(opponent, mapName, link), nil
			}})
		}
		return nil
	})
	return due, err
}

const openNotes = "(SELECT count(*) FROM review_notes n WHERE n.team_id = $1 AND n.status = 'to_review')"

func (w *Worker) dueMatches(ctx context.Context, c channel) ([]message, error) {
	rows, err := w.pool.Query(
		ctx,
		`SELECT m.id, o.name, m.scheduled_at, m.format, m.maps, `+openNotes+`
		FROM team_matches m JOIN teams o ON o.id = m.opponent_id
		WHERE m.team_id = $1 AND m.scheduled_at > $2 AND m.scheduled_at <= $3
		ORDER BY m.scheduled_at`,
		c.teamID, w.now(), w.now().Add(remindBefore),
	)
	if err != nil {
		return nil, err
	}
	matches, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (nextMatch, error) {
		var match nextMatch
		err := row.Scan(&match.id, &match.opponent, &match.at, &match.format, &match.maps, &match.openNotes)
		return match, err
	})
	due := []message{}
	for _, match := range matches {
		// A match that moves is announced again.
		subject := fmt.Sprintf("%d@%d", match.id, match.at.Unix())
		due = append(due, message{"match", subject, func(context.Context) (string, error) {
			return reminderText(match, fmt.Sprintf("%s/teams/%d/matches/%d", w.webURL, c.teamID, match.id), w.webURL+"/review"), nil
		}})
	}
	return due, err
}

// dueNotes counts the notes to review once a week.
func (w *Worker) dueNotes(ctx context.Context, c channel) ([]message, error) {
	now := w.now().UTC()
	monday := now.AddDate(0, 0, -(int(now.Weekday())+6)%7)
	start := time.Date(monday.Year(), monday.Month(), monday.Day(), notesHour, 0, 0, 0, time.UTC)
	// After a day it is no longer the reminder of the week.
	if now.Before(start) || now.Sub(start) > remindBefore || c.since.After(start) {
		return nil, nil
	}
	var count int
	if err := w.pool.QueryRow(ctx, "SELECT "+openNotes, c.teamID).Scan(&count); err != nil || count == 0 {
		return nil, err
	}
	return []message{{"notes", start.Format(time.DateOnly), func(context.Context) (string, error) {
		return notesText(count, w.webURL+"/review"), nil
	}}}, nil
}
