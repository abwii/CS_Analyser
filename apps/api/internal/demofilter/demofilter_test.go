package demofilter

import (
	"net/url"
	"testing"
	"time"
)

func TestParse(t *testing.T) {
	filter, err := Parse(url.Values{})
	if err != nil || len(filter.Types) != 3 || filter.SeasonID != nil || filter.Since != nil || filter.Latest != 0 {
		t.Errorf("expected every match, got %+v, %v", filter, err)
	}
	filter, err = Parse(url.Values{"types": {"official"}, "season": {"4"}, "days": {"30"}, "latest": {"5"}})
	if err != nil || len(filter.Types) != 1 || *filter.SeasonID != 4 || filter.Latest != 5 {
		t.Errorf("unexpected filter: %+v, %v", filter, err)
	}
	if ago := time.Since(*filter.Since).Hours() / 24; ago < 29.9 || ago > 30.1 {
		t.Errorf("expected 30 days ago, got %v", ago)
	}
	for _, query := range []url.Values{{"types": {"x"}}, {"season": {"x"}}, {"days": {"0"}}, {"days": {"9999"}}, {"latest": {"-1"}}, {"latest": {"x"}}} {
		if _, err := Parse(query); err == nil {
			t.Errorf("%v: expected an error", query)
		}
	}
}
