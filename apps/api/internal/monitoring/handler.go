package monitoring

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const failuresShown = 20

type Alert struct {
	Kind  string    `json:"kind"`
	Since time.Time `json:"since"`
}

// Processing is about the demos of the last day.
type Processing struct {
	Finished int `json:"finished"`
	Failed   int `json:"failed"`
	// Seconds are nil without any demo.
	MedianSeconds  *float64 `json:"medianSeconds"`
	LongestSeconds *float64 `json:"longestSeconds"`
}

type Failure struct {
	FileName string    `json:"fileName"`
	At       time.Time `json:"at"`
	Reason   string    `json:"reason"`
	// Retrying tells that the demo is still in the queue for another attempt.
	Retrying bool `json:"retrying"`
}

type Report struct {
	Queue      Queue          `json:"queue"`
	Processing Processing     `json:"processing"`
	Requests   RequestsReport `json:"requests"`
	Alerts     []Alert        `json:"alerts"`
	Failures   []Failure      `json:"failures"`
	// Told is whether alerts are sent somewhere.
	Told bool `json:"told"`
}

func load(ctx context.Context, pool *pgxpool.Pool) (Report, error) {
	var report Report
	var err error
	if report.Queue, err = loadQueue(ctx, pool, time.Now()); err != nil {
		return report, err
	}
	p := &report.Processing
	if err := pool.QueryRow(
		ctx,
		`SELECT count(*), count(*) FILTER (WHERE status = 'failed'),
			percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds), max(seconds)
		FROM (SELECT status, extract(epoch FROM finished_at - started_at)::float8 AS seconds FROM demo_uploads WHERE finished_at > now() - interval '1 day') u`,
	).Scan(&p.Finished, &p.Failed, &p.MedianSeconds, &p.LongestSeconds); err != nil {
		return report, err
	}
	rows, err := pool.Query(ctx, "SELECT kind, since FROM alerts ORDER BY since, kind")
	if err != nil {
		return report, err
	}
	if report.Alerts, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Alert]); err != nil {
		return report, err
	}
	rows, err = pool.Query(
		ctx,
		`SELECT file_name, coalesce(finished_at, started_at, created_at) AS at, error, status <> 'failed'
		FROM demo_uploads WHERE error IS NOT NULL ORDER BY at DESC, id DESC LIMIT $1`, failuresShown,
	)
	if err != nil {
		return report, err
	}
	report.Failures, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Failure])
	return report, err
}

// NewHandler gives the administration page the state of the API and the worker.
func NewHandler(pool *pgxpool.Pool, requests *Requests, told bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		report, err := load(r.Context(), pool)
		if err != nil {
			log.Printf("failed to load the monitoring: %v", err)
			http.Error(w, "failed to load the monitoring", http.StatusInternalServerError)
			return
		}
		report.Requests = requests.report()
		report.Told = told
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(report); err != nil {
			log.Printf("failed to write the monitoring: %v", err)
		}
	}
}
