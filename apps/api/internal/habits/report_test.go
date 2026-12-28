package habits

import (
	"slices"
	"strings"
	"testing"
)

func TestReportWordsEveryVerdict(t *testing.T) {
	for _, r := range rules {
		for _, kind := range []Kind{Good, Bad} {
			if kind == Good && r.goodLabel == "" {
				continue
			}
			report := strings.Join(Report([]Verdict{{Rule: r.id, Kind: kind, Value: 42}}, make([]Match, 2)), " ")
			if !strings.Contains(report, "42") || strings.Contains(report, "%!") {
				t.Errorf("%s/%s is badly worded: %q", r.id, kind, report)
			}
		}
	}
}

func TestReportStructure(t *testing.T) {
	predictable := Verdict{Rule: RuleSetups, Kind: Bad, Value: 80}
	matches := []Match{{Verdicts: []Verdict{predictable}}, {Verdicts: []Verdict{predictable}}, {}}
	got := Report([]Verdict{{Rule: RuleKAST, Kind: Good, Value: 80}, predictable}, matches)
	want := []string{
		"Over the last 3 matches. Strengths. They contribute in 80% of rounds (kill, assist, survival or traded death).",
		"To work on. Their CT position is predictable: they hold the same area in 80% of rounds.",
		"Keeps coming back: predictable CT position (2 of 3 matches).",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("unexpected report:\n%s", strings.Join(got, "\n"))
	}
}

func TestReportWithoutVerdictsOrMatches(t *testing.T) {
	if report := Report(nil, nil); len(report) != 0 {
		t.Fatalf("expected no report, got %q", report)
	}
	if report := Report(nil, make([]Match, 1)); len(report) != 1 || !strings.HasPrefix(report[0], "In the only match on record, no habit") {
		t.Fatalf("unexpected report: %q", report)
	}
}
