// Package demofilter reads which matches an analysis is about.
package demofilter

import (
	"errors"
	"net/url"
	"strconv"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

const (
	maxLatest = 200
	maxDays   = 3650
)

// Filter keeps every match when empty but for the types.
type Filter struct {
	Types []string
	// SeasonID is nil for any season.
	SeasonID *int64
	// Since is nil for any date.
	Since *time.Time
	// Latest is how many matches to keep, the last ones, or 0 for all.
	Latest int
}

// All keeps every match.
func All() Filter {
	types, _ := matchtype.ParseFilter("")
	return Filter{Types: types}
}

// Parse reads the types, season, days and latest parameters of a query.
func Parse(query url.Values) (Filter, error) {
	types, err := matchtype.ParseFilter(query.Get("types"))
	if err != nil {
		return Filter{}, err
	}
	filter := Filter{Types: types}
	if raw := query.Get("season"); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			return Filter{}, errors.New("invalid season id")
		}
		filter.SeasonID = &id
	}
	days, err := count(query.Get("days"), maxDays)
	if err != nil {
		return Filter{}, errors.New("days must be a number from 1 to 3650")
	}
	if days > 0 {
		since := time.Now().AddDate(0, 0, -days)
		filter.Since = &since
	}
	if filter.Latest, err = count(query.Get("latest"), maxLatest); err != nil {
		return Filter{}, errors.New("latest must be a number from 1 to 200")
	}
	return filter, nil
}

func count(raw string, most int) (int, error) {
	if raw == "" {
		return 0, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 1 || value > most {
		return 0, errors.New("out of range")
	}
	return value, nil
}
