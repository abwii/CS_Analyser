// Package monitoring measures the API and the worker, and tells the
// administrator when demos are no longer processed.
package monitoring

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	lookEvery = time.Minute
	// silentAfter is how long the worker, which writes every minute, can say
	// nothing. With lookEvery, a worker that stops is known within 6 minutes.
	silentAfter = 5 * time.Minute
	// stuckAfter is how long a demo can wait while no other one ends. The
	// longest demos take about a minute.
	stuckAfter = 10 * time.Minute
	// manyFailures in an hour is an alert when they are half of the demos.
	manyFailures = 5
)

// Queue is what the worker still has to do, and whether it is there to do it.
type Queue struct {
	// WorkerSeenAt is nil until a worker runs for the first time.
	WorkerSeenAt  *time.Time `json:"workerSeenAt"`
	WorkerRunning bool       `json:"workerRunning"`
	Waiting       int        `json:"waiting"`
	// OldestSince is when the demo waiting the longest was sent.
	OldestSince  *time.Time `json:"oldestSince"`
	LastFinished *time.Time `json:"-"`
	// HourFinished and HourFailed count the demos of the last hour. A demo that
	// waits for another attempt after a problem counts as a failure.
	HourFinished int `json:"-"`
	HourFailed   int `json:"-"`
}

func loadQueue(ctx context.Context, pool *pgxpool.Pool, now time.Time) (Queue, error) {
	var q Queue
	err := pool.QueryRow(
		ctx,
		`SELECT (SELECT seen_at FROM worker_heartbeat),
			count(*) FILTER (WHERE waits), min(queued_at) FILTER (WHERE waits), max(finished_at),
			count(*) FILTER (WHERE finished_at > $1::timestamptz - interval '1 hour'),
			count(*) FILTER (WHERE (status = 'failed' AND finished_at > $1::timestamptz - interval '1 hour')
				OR (waits AND error IS NOT NULL AND started_at > $1::timestamptz - interval '1 hour'))
		FROM (SELECT *, status IN ('queued', 'processing') AND queued_at IS NOT NULL AS waits FROM demo_uploads) u`,
		now,
	).Scan(&q.WorkerSeenAt, &q.Waiting, &q.OldestSince, &q.LastFinished, &q.HourFinished, &q.HourFailed)
	q.WorkerRunning = q.WorkerSeenAt != nil && now.Sub(*q.WorkerSeenAt) < silentAfter
	return q, err
}

// problems returns what is wrong, with a sentence for each.
func (q Queue) problems(now time.Time) map[string]string {
	found := map[string]string{}
	longAgo := func(at *time.Time, limit time.Duration) bool { return at != nil && now.Sub(*at) >= limit }
	switch {
	case q.WorkerRunning:
		if longAgo(q.OldestSince, stuckAfter) && (q.LastFinished == nil || longAgo(q.LastFinished, stuckAfter)) {
			found["queue_stuck"] = fmt.Sprintf("The worker runs, but no demo has been processed for %d minutes. Waiting: %d.", int(stuckAfter.Minutes()), q.Waiting)
		}
	// A worker that never ran is only missing once there is work for it.
	case q.WorkerSeenAt != nil || longAgo(q.OldestSince, silentAfter):
		found["worker_stopped"] = fmt.Sprintf("The worker has stopped: demos are no longer processed. Waiting: %d.", q.Waiting)
	}
	if q.HourFailed >= manyFailures && 2*q.HourFailed >= q.HourFinished {
		found["many_failures"] = fmt.Sprintf("%d demos failed within an hour. The administration page gives the reasons.", q.HourFailed)
	}
	return found
}

var overMessages = map[string]string{
	"worker_stopped": "The worker runs again.",
	"queue_stuck":    "Demos are processed again.",
	"many_failures":  "Demos no longer fail in numbers.",
}

// Watcher looks for problems, and tells when one starts and when it ends.
type Watcher struct {
	Pool *pgxpool.Pool
	// Tell sends a message to the administrator. Nil when no channel is set:
	// the alerts are then only in the logs and on the administration page.
	Tell func(ctx context.Context, text string) error
}

func (w Watcher) Run(ctx context.Context) {
	// The worker starts after the API: give it time to say it is there.
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(lookEvery):
		}
		if err := w.look(ctx, time.Now()); err != nil && ctx.Err() == nil {
			log.Printf("failed to look after the worker: %v", err)
		}
	}
}

type alert struct {
	kind string
	told bool
}

func (w Watcher) look(ctx context.Context, now time.Time) error {
	queue, err := loadQueue(ctx, w.Pool, now)
	if err != nil {
		return err
	}
	problems := queue.problems(now)
	rows, err := w.Pool.Query(ctx, "SELECT kind, told_at IS NOT NULL FROM alerts")
	if err != nil {
		return err
	}
	known, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (alert, error) {
		var a alert
		err := row.Scan(&a.kind, &a.told)
		return a, err
	})
	if err != nil {
		return err
	}
	var failures []error
	told := map[string]bool{}
	for _, a := range known {
		told[a.kind] = a.told
		if problems[a.kind] != "" {
			continue
		}
		// Nobody has to know about the end of what they never heard of.
		if a.told {
			if err := w.tell(ctx, "[CS Analyser] Solved: "+overMessages[a.kind]); err != nil {
				failures = append(failures, err)
				continue
			}
		}
		_, err := w.Pool.Exec(ctx, "DELETE FROM alerts WHERE kind = $1", a.kind)
		failures = append(failures, err)
	}
	for kind, text := range problems {
		if told[kind] {
			continue
		}
		// Kept before it is sent, so that the administration page shows it even
		// when the message cannot leave. It is then sent the next time.
		if _, err := w.Pool.Exec(ctx, "INSERT INTO alerts (kind, since) VALUES ($1, $2) ON CONFLICT DO NOTHING", kind, now); err != nil {
			failures = append(failures, err)
			continue
		}
		if err := w.tell(ctx, "[CS Analyser] Alert: "+text); err != nil {
			failures = append(failures, err)
			continue
		}
		_, err := w.Pool.Exec(ctx, "UPDATE alerts SET told_at = $2 WHERE kind = $1", kind, now)
		failures = append(failures, err)
	}
	return errors.Join(failures...)
}

func (w Watcher) tell(ctx context.Context, text string) error {
	log.Print(strings.TrimPrefix(text, "[CS Analyser] "))
	if w.Tell == nil {
		return nil
	}
	return w.Tell(ctx, text)
}
