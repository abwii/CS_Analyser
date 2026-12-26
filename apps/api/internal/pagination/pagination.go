// Package pagination holds the page/pageSize query-parameter parsing shared
// by every paginated list endpoint (admin users, demos, player matches...).
package pagination

import "strconv"

// ParsePositiveInt parses raw as a positive integer, falling back to
// fallback when raw is empty, not a number, or not strictly positive.
func ParsePositiveInt(raw string, fallback int) int {
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 1 {
		return fallback
	}
	return value
}

// Clamp caps value to max when it exceeds it.
func Clamp(value, max int) int {
	if value > max {
		return max
	}
	return value
}

// Offset computes the SQL OFFSET for a 1-indexed page of the given size.
func Offset(page, pageSize int) int {
	return (page - 1) * pageSize
}
