package monitoring

import (
	"net/http"
	"sort"
	"sync"
	"time"
)

const (
	windowLength = 5 * time.Minute
	windowCount  = 12
	slowRoutes   = 5
)

// limits are the durations, in milliseconds, that sort the requests. The last
// group holds whatever is slower.
var limits = []int{10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000}

type counts struct {
	requests, errors int
	groups           [11]int
}

func (c *counts) add(other *counts) {
	c.requests += other.requests
	c.errors += other.errors
	for i := range c.groups {
		c.groups[i] += other.groups[i]
	}
}

// within returns the duration that 95 requests out of 100 do not exceed.
func (c *counts) within() int {
	left := c.requests - c.requests/20
	for i, count := range c.groups {
		if left -= count; left <= 0 && i < len(limits) {
			return limits[i]
		}
	}
	return limits[len(limits)-1]
}

type window struct {
	start  time.Time
	routes map[string]*counts
}

// Requests counts what the API answered during the last hour. It starts again
// from nothing with the API.
type Requests struct {
	mu      sync.Mutex
	windows [windowCount]window
	now     func() time.Time
}

func NewRequests() *Requests { return &Requests{now: time.Now} }

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	if w.status == 0 {
		w.status = status
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// Middleware measures every request but those that stay open.
func (m *Requests) Middleware(open map[string]bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if open[r.URL.Path] {
			next.ServeHTTP(w, r)
			return
		}
		start := m.now()
		recorder := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(recorder, r)
		// The mux writes the route it chose. Without it anyone could fill the
		// memory by asking for addresses that do not exist.
		route := r.Pattern
		if route == "" {
			route = "unknown"
		}
		m.count(route, recorder.status, m.now().Sub(start))
	})
}

func (m *Requests) count(route string, status int, took time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	start := m.now().Truncate(windowLength)
	current := &m.windows[int(start.Unix()/int64(windowLength.Seconds()))%windowCount]
	if !current.start.Equal(start) {
		*current = window{start: start, routes: map[string]*counts{}}
	}
	c := current.routes[route]
	if c == nil {
		c = &counts{}
		current.routes[route] = c
	}
	c.requests++
	if status >= 500 {
		c.errors++
	}
	c.groups[sort.SearchInts(limits, int(took.Milliseconds()))]++
}

type RouteReport struct {
	Route    string `json:"route"`
	Requests int    `json:"requests"`
	Errors   int    `json:"errors"`
	// Within is the time, in milliseconds, of 95 requests out of 100.
	Within int `json:"within"`
}

type RequestsReport struct {
	RouteReport
	// Slowest routes first.
	Slowest []RouteReport `json:"slowest"`
}

func (m *Requests) report() RequestsReport {
	m.mu.Lock()
	defer m.mu.Unlock()
	var total counts
	routes := map[string]*counts{}
	for _, w := range m.windows {
		if m.now().Sub(w.start) >= windowCount*windowLength {
			continue
		}
		for route, c := range w.routes {
			if routes[route] == nil {
				routes[route] = &counts{}
			}
			routes[route].add(c)
			total.add(c)
		}
	}
	report := RequestsReport{RouteReport: total.report("")}
	report.Slowest = make([]RouteReport, 0, len(routes))
	for route, c := range routes {
		report.Slowest = append(report.Slowest, c.report(route))
	}
	sort.Slice(report.Slowest, func(i, j int) bool {
		a, b := report.Slowest[i], report.Slowest[j]
		if a.Within != b.Within {
			return a.Within > b.Within
		}
		return a.Route < b.Route
	})
	report.Slowest = report.Slowest[:min(slowRoutes, len(report.Slowest))]
	return report
}

func (c *counts) report(route string) RouteReport {
	r := RouteReport{Route: route, Requests: c.requests, Errors: c.errors}
	if c.requests > 0 {
		r.Within = c.within()
	}
	return r
}
