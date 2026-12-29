package admin

import "testing"

func TestMapRowToCompetitiveMapWithoutImageOrBounds(t *testing.T) {
	row := mapRow{ID: 1, Name: "de_mirage", Active: true}

	m := row.toCompetitiveMap("https://api.example.com")

	if m.ImageURL != "" {
		t.Fatalf("expected no image url, got %q", m.ImageURL)
	}
	if m.Bounds != nil {
		t.Fatalf("expected no bounds, got %+v", m.Bounds)
	}
}

func TestMapRowToCompetitiveMapWithImageAndBounds(t *testing.T) {
	imageKey := "maps/1-abcd.png"
	minX, maxX, minY, maxY := -100.0, 100.0, -50.0, 50.0
	row := mapRow{
		ID: 42, Name: "de_mirage", Active: true,
		ImageKey: &imageKey,
		MinX:     &minX, MaxX: &maxX, MinY: &minY, MaxY: &maxY,
	}

	m := row.toCompetitiveMap("https://api.example.com")

	if m.ImageURL != "https://api.example.com/maps/42/image" {
		t.Fatalf("unexpected image url: %s", m.ImageURL)
	}
	if m.Bounds == nil || *m.Bounds != (WorldBounds{MinX: -100, MaxX: 100, MinY: -50, MaxY: 50}) {
		t.Fatalf("unexpected bounds: %+v", m.Bounds)
	}
}

func TestMapRowToCompetitiveMapIgnoresEmptyImageKey(t *testing.T) {
	empty := ""
	row := mapRow{ID: 1, Name: "de_mirage", Active: true, ImageKey: &empty}

	m := row.toCompetitiveMap("https://api.example.com")

	if m.ImageURL != "" {
		t.Fatalf("expected no image url for an empty key, got %q", m.ImageURL)
	}
}

func TestMapRowToCompetitiveMapRequiresAllFourBounds(t *testing.T) {
	minX, maxX := -100.0, 100.0
	row := mapRow{ID: 1, Name: "de_mirage", Active: true, MinX: &minX, MaxX: &maxX}

	m := row.toCompetitiveMap("https://api.example.com")

	if m.Bounds != nil {
		t.Fatalf("expected no bounds when only two of four are set, got %+v", m.Bounds)
	}
}

func TestMapRowToCompetitiveMapFallsBackOnTheGame(t *testing.T) {
	version, lowerVersion, uploaded := "abc", "def", "maps/1-abcd.png"
	row := mapRow{ID: 1, Name: "de_train", GameVersion: &version, GameLowerVersion: &lowerVersion}

	m := row.toCompetitiveMap("https://api.example.com")
	if m.ImageURL != "https://api.example.com/maps/de_train/images/radar?v=abc" || !m.ImageFromGame {
		t.Errorf("expected the radar of the game, got %+v", m)
	}
	if m.LowerImageURL != "https://api.example.com/maps/de_train/images/lower?v=def" {
		t.Errorf("unexpected lower level: %s", m.LowerImageURL)
	}

	row.ImageKey = &uploaded
	if m := row.toCompetitiveMap("https://api.example.com"); m.ImageURL != "https://api.example.com/maps/1/image" || m.ImageFromGame {
		t.Errorf("expected the uploaded radar to win, got %+v", m)
	}
}
