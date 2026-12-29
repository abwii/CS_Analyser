// Package mapimages gets the radar images of the game, how they are placed on
// the map, and a photo of each map. They belong to Valve, so they are fetched
// by each installation and never shipped with the code.
package mapimages

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path"
	"regexp"
	"slices"
	"time"
)

const (
	maxIndexSize = 4 << 20
	maxImageSize = 12 << 20
)

var mapNamePattern = regexp.MustCompile(`^[a-z0-9_]{1,64}$`)

// source reads the files published by https://github.com/MurkyYT/cs2-map-icons
// after each update of the game.
type source struct {
	baseURL string
	client  *http.Client
}

func newSource(baseURL string) source {
	return source{baseURL: baseURL, client: &http.Client{Timeout: time.Minute}}
}

type index struct {
	Maps map[string]indexEntry `json:"maps"`
}

type indexEntry struct {
	RadarPaths []string   `json:"radar_paths"`
	PhotoPaths []string   `json:"thumb_paths"`
	Placement  *placement `json:"radar_info"`
}

// placement is the overview file of a map in the game.
type placement struct {
	PosX             *float64           `json:"pos_x"`
	PosY             *float64           `json:"pos_y"`
	Scale            *float64           `json:"scale"`
	VerticalSections map[string]section `json:"verticalsections"`
}

type section struct {
	AltitudeMax float64 `json:"AltitudeMax"`
}

func (p *placement) valid() bool {
	return p != nil && p.PosX != nil && p.PosY != nil && p.Scale != nil && *p.Scale > 0
}

// lowerBelow is the altitude under which the lower level starts, if any.
func (p *placement) lowerBelow() *float64 {
	if lower, ok := p.VerticalSections["lower"]; ok {
		return &lower.AltitudeMax
	}
	return nil
}

// firstOf returns where the first of these files is among the listed ones.
// Only names are taken from the index: a file is always read from the source.
func firstOf(directory string, listed []string, names ...string) string {
	for _, name := range names {
		if slices.ContainsFunc(listed, func(url string) bool { return path.Base(url) == name }) {
			return "images/" + directory + "/" + name
		}
	}
	return ""
}

// images returns the files to keep for a map. A map may come with several radar
// images: the first name is the one drawn for the coordinates of the game.
func (e indexEntry) images(mapName string) map[string]string {
	found := map[string]string{
		kindPhoto: firstOf("thumbs", e.PhotoPaths, mapName+"_png.png", mapName+"_1_png.png"),
	}
	// A radar image that nothing places would show players in the wrong spot.
	if e.Placement.valid() {
		found[kindRadar] = firstOf("radars", e.RadarPaths, mapName+"_radar_psd.png", mapName+"_radar_tga.png", mapName+"_radar.png")
		if e.Placement.lowerBelow() != nil {
			found[kindLower] = firstOf("radars", e.RadarPaths, mapName+"_lower_radar_psd.png", mapName+"_lower_radar_tga.png")
		}
	}
	for kind, file := range found {
		if file == "" {
			delete(found, kind)
		}
	}
	return found
}

func (s source) index(ctx context.Context) (index, error) {
	data, _, err := s.get(ctx, "data/available.json", "", maxIndexSize)
	if err != nil {
		return index{}, err
	}
	var parsed index
	if err := json.Unmarshal(data, &parsed); err != nil {
		return index{}, fmt.Errorf("reading the list of maps: %w", err)
	}
	if len(parsed.Maps) == 0 {
		return index{}, errors.New("the list of maps is empty")
	}
	return parsed, nil
}

// get reads a file. It returns no data when the file still has this etag.
func (s source) get(ctx context.Context, file, etag string, limit int64) (data []byte, newETag string, err error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.baseURL+"/"+file, nil)
	if err != nil {
		return nil, "", err
	}
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}
	response, err := s.client.Do(request)
	if err != nil {
		return nil, "", err
	}
	defer response.Body.Close()
	if etag != "" && response.StatusCode == http.StatusNotModified {
		return nil, etag, nil
	}
	if response.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("%s: unexpected status %d", file, response.StatusCode)
	}
	data, err = io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, "", fmt.Errorf("%s: %w", file, err)
	}
	if int64(len(data)) > limit {
		return nil, "", fmt.Errorf("%s: larger than %d bytes", file, limit)
	}
	return data, response.Header.Get("ETag"), nil
}
