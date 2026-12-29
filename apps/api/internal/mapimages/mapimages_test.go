package mapimages

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/radar"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// memoryStore keeps the objects in memory.
type memoryStore map[string][]byte

func (m memoryStore) PutObject(_ context.Context, in *s3.PutObjectInput, _ ...func(*s3.Options)) (*s3.PutObjectOutput, error) {
	data, err := io.ReadAll(in.Body)
	m[*in.Key] = data
	return &s3.PutObjectOutput{}, err
}

func (m memoryStore) GetObject(_ context.Context, in *s3.GetObjectInput, _ ...func(*s3.Options)) (*s3.GetObjectOutput, error) {
	data, ok := m[*in.Key]
	if !ok {
		return nil, errors.New("no such key")
	}
	return &s3.GetObjectOutput{Body: io.NopCloser(bytes.NewReader(data))}, nil
}

func (m memoryStore) DeleteObject(_ context.Context, in *s3.DeleteObjectInput, _ ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	delete(m, *in.Key)
	return &s3.DeleteObjectOutput{}, nil
}

// published is what the source serves, by path. sent lists what it had to send.
type published struct {
	files map[string][]byte
	sent  []string
}

func (p *published) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	file := strings.TrimPrefix(r.URL.Path, "/")
	data, ok := p.files[file]
	if !ok {
		http.NotFound(w, r)
		return
	}
	etag := fmt.Sprintf(`"%d-%x"`, len(data), data[len(data)/2])
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	p.sent = append(p.sent, file)
	_, _ = w.Write(data)
}

func picture(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for x := range width {
		img.Set(x, x%height, color.RGBA{R: uint8(x), A: 255})
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

const maplist = `{"maps": {
	"de_nuke": {
		"radar_paths": ["https://elsewhere/de_nuke_radar_tga.png", "https://elsewhere/de_nuke_lower_radar_psd.png", "https://elsewhere/de_nuke_radar_psd.png"],
		"thumb_paths": ["https://elsewhere/de_nuke_1_png.png", "https://elsewhere/de_nuke_png.png"],
		"radar_info": {"pos_x": -100, "pos_y": 200, "scale": 2, "verticalsections": {"default": {"AltitudeMax": 9000}, "lower": {"AltitudeMax": -500}}}
	},
	"de_old": {"radar_paths": ["https://elsewhere/de_old_radar_psd.png"], "thumb_paths": ["https://elsewhere/de_old_1_png.png"]}
}}`

func newTestImporter(t *testing.T) (*Importer, *pgxpool.Pool, memoryStore, *published) {
	t.Helper()
	pool := testdb.New(t)
	exec(t, pool, `INSERT INTO competitive_maps (name) VALUES ('de_old'), ('../de_evil'), ('de_workshop')`)
	remote := &published{files: map[string][]byte{
		"data/available.json":                       []byte(maplist),
		"images/radars/de_nuke_radar_psd.png":       picture(t, 32, 32),
		"images/radars/de_nuke_lower_radar_psd.png": picture(t, 48, 48),
		"images/thumbs/de_nuke_png.png":             picture(t, 1920, 1080),
		"images/thumbs/de_old_1_png.png":            picture(t, 320, 180),
	}}
	server := httptest.NewServer(remote)
	t.Cleanup(server.Close)
	store := memoryStore{}
	return NewImporter(pool, store, "bucket", server.URL), pool, store, remote
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql); err != nil {
		t.Fatal(err)
	}
}

func loadMap(t *testing.T, pool *pgxpool.Pool, name string) radar.Map {
	t.Helper()
	loaded, err := radar.Load(context.Background(), pool, name, "http://api")
	if err != nil {
		t.Fatal(err)
	}
	return loaded
}

func mustSync(t *testing.T, importer *Importer) {
	t.Helper()
	if err := importer.sync(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestSyncPlacesTheRadarsOfTheGame(t *testing.T) {
	importer, pool, store, remote := newTestImporter(t)
	mustSync(t, importer)

	nuke := loadMap(t, pool, "de_nuke")
	if *nuke.Bounds != (radar.Bounds{MinX: -100, MaxX: 1948, MinY: -1848, MaxY: 200}) {
		t.Errorf("unexpected bounds: %+v", nuke.Bounds)
	}
	if !strings.HasPrefix(nuke.ImageURL, "http://api/maps/de_nuke/images/radar?v=") {
		t.Errorf("unexpected radar image: %q", nuke.ImageURL)
	}
	if nuke.Lower == nil || nuke.Lower.BelowZ != -500 || !strings.HasPrefix(nuke.Lower.ImageURL, "http://api/maps/de_nuke/images/lower?v=") {
		t.Errorf("unexpected lower level: %+v", nuke.Lower)
	}
	if old := loadMap(t, pool, "de_old"); old.ImageURL != "" || old.Bounds != nil {
		t.Errorf("expected no radar on a map the game does not place, got %+v", old)
	}
	if len(store) != 4 {
		t.Errorf("expected 4 images, got %v", slices.Sorted(maps.Keys(store)))
	}

	handler := http.NewServeMux()
	handler.HandleFunc("GET /maps/{name}/images/{kind}", NewImageHandler(pool, store, "bucket"))
	get := func(path string) *httptest.ResponseRecorder {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		return response
	}
	if response := get("/maps/de_nuke/images/radar"); !bytes.Equal(response.Body.Bytes(), remote.files["images/radars/de_nuke_radar_psd.png"]) {
		t.Errorf("unexpected radar image, status %d", response.Code)
	}
	photo, err := jpeg.DecodeConfig(get("/maps/de_nuke/images/photo").Body)
	if err != nil || photo.Width != 640 || photo.Height != 360 {
		t.Errorf("expected a photo of 640 by 360, got %+v, %v", photo, err)
	}
	for _, path := range []string{"/maps/de_old/images/radar", "/maps/de_none/images/photo", "/maps/de_nuke/images/other"} {
		if response := get(path); response.Code != http.StatusNotFound {
			t.Errorf("%s: expected 404, got %d", path, response.Code)
		}
	}
}

func TestSyncOnlyFetchesWhatChanged(t *testing.T) {
	importer, pool, store, remote := newTestImporter(t)
	mustSync(t, importer)
	before := loadMap(t, pool, "de_nuke").ImageURL

	remote.sent = nil
	mustSync(t, importer)
	if len(remote.sent) != 0 {
		t.Errorf("expected nothing to be asked on the same day, got %v", remote.sent)
	}

	exec(t, pool, "UPDATE game_maps SET checked_at = now() - interval '2 days'")
	mustSync(t, importer)
	if !slices.Equal(remote.sent, []string{"data/available.json"}) {
		t.Errorf("expected no image to be sent again, got %v", remote.sent)
	}
	if after := loadMap(t, pool, "de_nuke").ImageURL; after != before {
		t.Errorf("the image did not change, but its address did: %s then %s", before, after)
	}

	remote.files["images/radars/de_nuke_radar_psd.png"] = picture(t, 64, 64)
	exec(t, pool, "UPDATE game_maps SET checked_at = now() - interval '2 days'")
	mustSync(t, importer)
	if after := loadMap(t, pool, "de_nuke").ImageURL; after == before {
		t.Error("expected a new address for the new image")
	}
	if len(store) != 4 {
		t.Errorf("expected the previous image to be deleted, got %v", slices.Sorted(maps.Keys(store)))
	}
}

func TestSyncKeepsWhatItHasWhenTheSourceFails(t *testing.T) {
	importer, pool, store, remote := newTestImporter(t)
	mustSync(t, importer)
	before := loadMap(t, pool, "de_nuke").ImageURL

	failures := map[string]func(){
		"no list":         func() { delete(remote.files, "data/available.json") },
		"empty list":      func() { remote.files["data/available.json"] = []byte(`{"maps": {}}`) },
		"missing image":   func() { delete(remote.files, "images/radars/de_nuke_radar_psd.png") },
		"not an image":    func() { remote.files["images/radars/de_nuke_radar_psd.png"] = []byte("<html>nope</html>") },
		"oversized image": func() { remote.files["images/radars/de_nuke_radar_psd.png"] = picture(t, maxImageSide+1, 1) },
	}
	for name, breakSource := range failures {
		t.Run(name, func(t *testing.T) {
			intact := maps.Clone(remote.files)
			defer func() { remote.files = intact }()
			breakSource()
			exec(t, pool, "UPDATE game_maps SET checked_at = now() - interval '2 days'")
			if err := importer.sync(context.Background()); err == nil {
				t.Error("expected an error")
			}
			if after := loadMap(t, pool, "de_nuke").ImageURL; after != before || len(store) != 4 {
				t.Errorf("expected the images to stay, got %q and %d objects", after, len(store))
			}
			if due, err := importer.dueMaps(context.Background()); err != nil || !slices.Contains(due, "de_nuke") {
				t.Errorf("expected de_nuke to be tried again, got %v, %v", due, err)
			}
		})
	}
}

func TestAnAdministratorComesBeforeTheGame(t *testing.T) {
	importer, pool, _, _ := newTestImporter(t)
	exec(t, pool, `UPDATE competitive_maps SET id = 77, image_key = 'mine', bounds_min_x = 0, bounds_max_x = 1, bounds_min_y = 2, bounds_max_y = 3
		WHERE name = 'de_nuke'`)
	mustSync(t, importer)

	nuke := loadMap(t, pool, "de_nuke")
	if nuke.ImageURL != "http://api/maps/77/image" || *nuke.Bounds != (radar.Bounds{MinX: 0, MaxX: 1, MinY: 2, MaxY: 3}) {
		t.Errorf("expected the upload and the calibration to stay, got %+v, bounds %+v", nuke, nuke.Bounds)
	}
	if !strings.Contains(nuke.Lower.ImageURL, "/maps/de_nuke/images/lower") {
		t.Errorf("expected the lower level of the game, got %q", nuke.Lower.ImageURL)
	}
}
