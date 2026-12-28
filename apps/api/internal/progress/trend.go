// Package progress follows the statistics of a team and its players from match
// to match, and the goals set on them.
package progress

import (
	"math"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

const (
	// minMatches is how many it takes to compare two periods: with fewer, even
	// the largest gap can be luck.
	minMatches = 6
	// recentMatches is the most that count as the present.
	recentMatches = 5
	// luck is how often chance alone may give a gap that is called a change.
	luck = 0.1
)

type Change string

const (
	Better Change = "better"
	Worse  Change = "worse"
	// Unclear is a gap that luck could explain.
	Unclear Change = "unclear"
	TooFew  Change = "too_few"
)

// Point is a statistic in one match.
type Point struct {
	DemoID    string    `json:"demoId"`
	MapName   string    `json:"mapName"`
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	Value     float64   `json:"value"`
	// Of is what it was measured on, such as rounds or deaths.
	Of int `json:"of"`
}

// Trend compares two periods.
type Trend struct {
	// Before and Now are null without a match.
	Before *float64 `json:"before"`
	Now    *float64 `json:"now"`
	// BeforeMatches and NowMatches are how many matches each covers.
	BeforeMatches int    `json:"beforeMatches"`
	NowMatches    int    `json:"nowMatches"`
	Change        Change `json:"change"`
}

// Statistic is a number followed from match to match, oldest first.
type Statistic struct {
	ID             string  `json:"id"`
	Unit           string  `json:"unit"`
	HigherIsBetter bool    `json:"higherIsBetter"`
	MinSample      int     `json:"minSample"`
	Points         []Point `json:"points"`
	// Official and Practice compare the latest matches with those before.
	Official Trend `json:"official"`
	Practice Trend `json:"practice"`
}

func (s *Statistic) follow() {
	officials, practices := []Point{}, []Point{}
	for _, point := range s.Points {
		if point.MatchType == matchtype.Official {
			officials = append(officials, point)
		} else {
			practices = append(practices, point)
		}
	}
	latest := func(points []Point) Trend {
		at := len(points) - min(recentMatches, len(points)/2)
		if len(points) == 1 {
			at = 0
		}
		return s.compare(points[:at], points[at:])
	}
	s.Official, s.Practice = latest(officials), latest(practices)
}

func (s *Statistic) compare(before, now []Point) Trend {
	trend := Trend{BeforeMatches: len(before), NowMatches: len(now), Change: TooFew}
	old, oldOf := mean(before)
	recent, recentOf := mean(now)
	if oldOf > 0 {
		trend.Before = &old
	}
	if recentOf > 0 {
		trend.Now = &recent
	}
	if len(before)+len(now) < minMatches || oldOf < s.MinSample || recentOf < s.MinSample {
		return trend
	}
	switch {
	case chance(before, now) > luck:
		trend.Change = Unclear
	case (recent > old) == s.HigherIsBetter:
		trend.Change = Better
	default:
		trend.Change = Worse
	}
	return trend
}

// mean weighs each match by what it was measured on.
func mean(points []Point) (value float64, of int) {
	sum := 0.0
	for _, point := range points {
		sum += point.Value * float64(point.Of)
		of += point.Of
	}
	return sum / float64(max(1, of)), of
}

// chance is how often a gap at least as large would come from sharing the same
// matches between the two periods at random. It assumes nothing about the
// statistic, and every way to share them is tried.
func chance(before, now []Point) float64 {
	all := append(append([]Point{}, before...), now...)
	total, totalOf := 0.0, 0.0
	for _, point := range all {
		total += point.Value * float64(point.Of)
		totalOf += float64(point.Of)
	}
	gap := func(sum, of float64) float64 {
		if of == 0 || of == totalOf {
			return 0
		}
		return math.Abs(sum/of - (total-sum)/(totalOf-of))
	}
	seen, seenOf := 0.0, 0.0
	for _, point := range now {
		seen += point.Value * float64(point.Of)
		seenOf += float64(point.Of)
	}
	observed := gap(seen, seenOf)
	if observed == 0 {
		return 1
	}

	shares, asLarge := 0, 0
	var share func(from, left int, sum, of float64)
	share = func(from, left int, sum, of float64) {
		if left == 0 {
			shares++
			// Adding in another order must not make the same gap smaller.
			if gap(sum, of) >= observed-1e-9 {
				asLarge++
			}
			return
		}
		for i := from; i <= len(all)-left; i++ {
			share(i+1, left-1, sum+all[i].Value*float64(all[i].Of), of+float64(all[i].Of))
		}
	}
	share(0, len(now), 0, 0)
	return float64(asLarge) / float64(shares)
}
