package matchtype

import (
	"slices"
	"testing"
)

func TestParseFilter(t *testing.T) {
	if types, err := ParseFilter(""); err != nil || len(types) != 3 {
		t.Errorf("expected every type, got %v %v", types, err)
	}
	if types, err := ParseFilter("official,matchmaking"); err != nil || !slices.Equal(types, []string{Official, Matchmaking}) {
		t.Errorf("unexpected types: %v %v", types, err)
	}
	for _, raw := range []string{"friendly", "official,", "official scrim"} {
		if _, err := ParseFilter(raw); err == nil {
			t.Errorf("%q: expected an error", raw)
		}
	}
}
