package habits

import (
	"fmt"
	"strings"
)

// sentence turns a verdict into a coaching remark. %s is the measured value.
var sentences = map[RuleID]map[Kind]string{
	RuleKAST: {
		Good: "They contribute in %s of rounds (kill, assist, survival or traded death)",
		Bad:  "They only contribute in %s of rounds (kill, assist, survival or traded death)",
	},
	RuleDamage: {
		Good: "They deal a lot of damage, with %s",
		Bad:  "They deal little damage, with %s",
	},
	RuleSurvival: {
		Good: "They are hard to kill, at %s",
		Bad:  "They give away too many lives, at %s",
	},
	RuleTrades: {
		Good: "Teammates are close when they fall: %s of their deaths are traded",
		Bad:  "They often die alone: only %s of their deaths are traded",
	},
	RuleOpenings: {
		Good: "They win %s of the opening duels they take",
		Bad:  "They win only %s of the opening duels they take",
	},
	RuleSetups: {
		Good: "Their CT position is hard to read: the most frequent area covers %s of rounds",
		Bad:  "Their CT position is predictable: they hold the same area in %s of rounds",
	},
}

// Report words the verdicts as short paragraphs: strengths, weaknesses, then
// the weaknesses that come back match after match.
func Report(overall []Verdict, matches []Match) []string {
	if len(matches) == 0 {
		return []string{}
	}
	period := fmt.Sprintf("Over the last %d matches", len(matches))
	if len(matches) == 1 {
		period = "In the only match on record"
	}

	paragraphs := []string{}
	if text := describe(overall, Good); text != "" {
		paragraphs = append(paragraphs, "Strengths. "+text)
	}
	if text := describe(overall, Bad); text != "" {
		paragraphs = append(paragraphs, "To work on. "+text)
	}
	if len(paragraphs) == 0 {
		return []string{period + ", no habit stands out: every metric is in the average range or was measured on too few rounds."}
	}
	paragraphs[0] = period + ". " + paragraphs[0]

	if text := recurring(matches); text != "" {
		paragraphs = append(paragraphs, text)
	}
	return paragraphs
}

func describe(verdicts []Verdict, kind Kind) string {
	parts := []string{}
	for _, verdict := range verdicts {
		if verdict.Kind == kind {
			parts = append(parts, fmt.Sprintf(sentences[verdict.Rule][kind], formatValue(verdict))+".")
		}
	}
	return strings.Join(parts, " ")
}

func formatValue(verdict Verdict) string {
	switch verdict.Rule {
	case RuleDamage:
		return fmt.Sprintf("%.0f damage per round", verdict.Value)
	case RuleSurvival:
		return fmt.Sprintf("%.2f deaths per round", verdict.Value)
	default:
		return fmt.Sprintf("%.0f%%", verdict.Value)
	}
}

// minRecurringMatches avoids calling two bad games in a row a habit.
const minRecurringMatches = 3

// recurring lists the bad verdicts seen in at least half of the matches.
func recurring(matches []Match) string {
	if len(matches) < minRecurringMatches {
		return ""
	}
	counts := map[RuleID]int{}
	for _, match := range matches {
		for _, verdict := range match.Verdicts {
			if verdict.Kind == Bad {
				counts[verdict.Rule]++
			}
		}
	}
	parts := []string{}
	for _, r := range rules {
		if count := counts[r.id]; count*2 >= len(matches) {
			parts = append(parts, fmt.Sprintf("%s (%d of %d matches)", strings.ToLower(r.badLabel[:1])+r.badLabel[1:], count, len(matches)))
		}
	}
	if len(parts) == 0 {
		return ""
	}
	return "Keeps coming back: " + strings.Join(parts, ", ") + "."
}
