package radar

import (
	"context"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestLoad(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), `
		DELETE FROM competitive_maps;
		INSERT INTO competitive_maps (id, name, image_key, lower_image_key, bounds_min_x, bounds_max_x, bounds_min_y, bounds_max_y)
		VALUES (1, 'de_nuke', 'k', 'l', NULL, NULL, NULL, NULL), (2, 'de_dust2', NULL, NULL, 0, 10, 20, 30)`); err != nil {
		t.Fatal(err)
	}
	load := func(name string) Map {
		loaded, err := Load(context.Background(), pool, name, "http://api")
		if err != nil {
			t.Fatal(err)
		}
		return loaded
	}

	nuke := load("de_nuke")
	if nuke.ImageURL != "http://api/maps/1/image" || *nuke.Bounds != (Bounds{MinX: -3453, MaxX: 3715, MinY: -4281, MaxY: 2887}) {
		t.Errorf("unexpected map: %+v, bounds %+v", nuke, nuke.Bounds)
	}
	if nuke.Lower == nil || *nuke.Lower != (LowerLevel{BelowZ: -495, ImageURL: "http://api/maps/1/image?level=lower"}) {
		t.Errorf("unexpected lower level: %+v", nuke.Lower)
	}
	if dust2 := load("de_dust2"); *dust2.Bounds != (Bounds{MinX: 0, MaxX: 10, MinY: 20, MaxY: 30}) || dust2.Lower != nil {
		t.Errorf("expected the calibration to win, got %+v", dust2.Bounds)
	}
	if unknown := load("de_unknown"); unknown.Bounds != nil || unknown.ImageURL != "" {
		t.Errorf("expected nothing on an unknown map, got %+v", unknown)
	}
}
