// Package matchtype names the kinds of match a demo can come from.
package matchtype

import (
	"errors"
	"slices"
	"strings"
)

const (
	Official    = "official"
	Scrim       = "scrim"
	Matchmaking = "matchmaking"
)

var all = []string{Official, Scrim, Matchmaking}

var ErrInvalid = errors.New("match type must be official, scrim or matchmaking")

func Valid(value string) bool {
	return slices.Contains(all, value)
}

// ParseFilter reads a comma-separated list. An empty one means every type.
func ParseFilter(raw string) ([]string, error) {
	if raw == "" {
		return all, nil
	}
	types := strings.Split(raw, ",")
	for _, value := range types {
		if !Valid(value) {
			return nil, ErrInvalid
		}
	}
	return types, nil
}
