package discord

import (
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/teamwork"
)

const (
	points = 3
	// clearGap is how far from the usual share a measure of a single match must
	// be to be worth a line, in percentage points.
	clearGap = 15
)

// labels word what the team did, before the figures.
var labels = map[teamwork.ID]string{
	teamwork.Openings:     "First kills",
	teamwork.Advantage:    "Rounds won 5 against 4",
	teamwork.Disadvantage: "Rounds won 4 against 5",
	teamwork.Trades:       "Deaths traded",
	teamwork.Support:      "Deaths with a teammate near",
	teamwork.AfterPlantA:  "Rounds won after planting on A",
	teamwork.AfterPlantB:  "Rounds won after planting on B",
	teamwork.RetakeA:      "Retakes of A",
	teamwork.RetakeB:      "Retakes of B",
	teamwork.ClutchA:      "Clutches with the bomb on A",
	teamwork.ClutchB:      "Clutches with the bomb on B",
	teamwork.ClutchNoBomb: "Clutches without a plant",
	teamwork.Pistols:      "Pistols won",
	teamwork.Conversion:   "Rounds won after a won pistol",
	teamwork.AgainstEcos:  "Rounds won against ecos",
	teamwork.OwnEcos:      "Rounds won while saving",
}

var special = strings.NewReplacer(
	`\`, `\\`, "*", `\*`, "_", `\_`, "~", `\~`, "`", "\\`", "|", `\|`, ">", `\>`, "[", `\[`, "]", `\]`, "#", `\#`, "\n", " ", "\r", " ",
	// Not a link, nor a mention.
	"://", ": //", "@", "@\u200b", "<", `\<`,
)

// plain writes a name chosen by someone so that Discord shows it as it is.
func plain(name string) string { return special.Replace(name) }

func mapLabel(name string) string {
	for _, prefix := range []string{"de_", "cs_"} {
		name = strings.TrimPrefix(name, prefix)
	}
	if name == "" {
		return "an unknown map"
	}
	return plain(strings.ToUpper(name[:1]) + name[1:])
}

func plural(count int, one, many string) string {
	if count == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", count, many)
}

// matchText sums up a match of the team: the score and what stands out. It
// names no player: some keep their profile private.
func matchText(team, opponent string, data matchdata.Dataset, link string) string {
	won := map[string]int{}
	played := map[string]int{}
	for _, round := range data.Rounds {
		played[round.Side]++
		if round.Won {
			won[round.Side]++
		}
	}
	own := won[matchdata.T] + won[matchdata.CT]
	against := len(data.Rounds) - own
	if opponent == "" {
		opponent = "opponent"
	}
	lines := []string{
		fmt.Sprintf("**%s %d - %d %s** on %s", plain(team), own, against, plain(opponent), mapLabel(data.Rounds[0].MapName)),
		fmt.Sprintf("Attack: %d of %d rounds won. Defence: %d of %d.", won[matchdata.T], played[matchdata.T], won[matchdata.CT], played[matchdata.CT]),
	}
	for _, point := range standOut(data) {
		lines = append(lines, "- "+point)
	}
	return strings.Join(append(lines, link), "\n")
}

// standOut lists what was the furthest from usual, to work on first.
func standOut(data matchdata.Dataset) []string {
	report := teamwork.Build(data, make([]string, len(data.Rounds)))
	byID := map[teamwork.ID]teamwork.Measure{}
	for _, measure := range report.Measures {
		byID[measure.ID] = measure
	}
	found := []string{}
	add := func(id teamwork.ID, verdict string) {
		measure := byID[id]
		percent := float64(measure.Count) / float64(measure.Of) * 100
		if len(found) < points && math.Abs(percent-float64(measure.Usual)) >= clearGap {
			found = append(found, fmt.Sprintf("%s: %s, %d of %d (usually %d%%)", verdict, labels[id], measure.Count, measure.Of, measure.Usual))
		}
	}
	// Two things to work on, a good one, then whatever is left.
	for _, id := range report.Weaknesses[:min(2, len(report.Weaknesses))] {
		add(id, "To work on")
	}
	for _, id := range report.Strengths {
		add(id, "Went well")
	}
	for _, id := range report.Weaknesses[min(2, len(report.Weaknesses)):] {
		add(id, "To work on")
	}
	return found
}

// opponentText tells that a demo of an opponent can be used.
func opponentText(opponent, mapName, link string) string {
	return fmt.Sprintf("A demo of **%s** on %s is ready.\n%s", plain(opponent), mapLabel(mapName), link)
}

type nextMatch struct {
	id        int64
	opponent  string
	at        time.Time
	format    string
	maps      []string
	openNotes int
}

func reminderText(match nextMatch, link, notesLink string) string {
	// Discord shows the time of whoever reads.
	text := fmt.Sprintf("Next match: **%s**, <t:%d:F> (<t:%d:R>), %s", plain(match.opponent), match.at.Unix(), match.at.Unix(), match.format)
	if len(match.maps) > 0 {
		names := make([]string, len(match.maps))
		for i, name := range match.maps {
			names[i] = mapLabel(name)
		}
		text += " on " + strings.Join(names, ", ")
	}
	text += ".\nPreparation: " + link
	if match.openNotes > 0 {
		text += fmt.Sprintf("\n%s still to review before: %s", plural(match.openNotes, "note", "notes"), notesLink)
	}
	return text
}

func notesText(count int, link string) string {
	return fmt.Sprintf("%s to review this week: %s", plural(count, "note", "notes"), link)
}
