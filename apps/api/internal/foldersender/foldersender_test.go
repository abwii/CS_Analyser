package foldersender

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"testing"
	"time"
)

const testPartSize = 6 << 20

// fakeServer keeps the demos it receives, and fails when told to.
type fakeServer struct {
	uploads  map[string]map[int][]byte
	sizes    map[string]int64
	names    []string
	demos    [][]byte
	failures int
	revoked  bool
	puts     int
}

func (s *fakeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case s.revoked || r.Header.Get("Authorization") != "Bearer csu_test":
		http.Error(w, "this token was revoked", http.StatusUnauthorized)
		return
	case s.failures > 0:
		s.failures--
		http.Error(w, "down", http.StatusBadGateway)
		return
	}
	mux := http.NewServeMux()
	parts := func(id string) int { return int((s.sizes[id] + testPartSize - 1) / testPartSize) }
	show := func(w http.ResponseWriter, id string) {
		received := []int{}
		for number := range s.uploads[id] {
			received = append(received, number)
		}
		_ = json.NewEncoder(w).Encode(progress{ID: id, PartSize: testPartSize, Parts: parts(id), Received: received})
	}
	mux.HandleFunc("POST /uploads", func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			FileName string
			Size     int64
		}
		_ = json.NewDecoder(r.Body).Decode(&input)
		if input.FileName == "bad.dem" {
			http.Error(w, "not a demo", http.StatusBadRequest)
			return
		}
		id := fmt.Sprintf("u%d", len(s.names))
		s.names = append(s.names, input.FileName)
		s.uploads[id], s.sizes[id] = map[int][]byte{}, input.Size
		show(w, id)
	})
	known := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if s.uploads[r.PathValue("id")] == nil {
				http.Error(w, "upload not found", http.StatusNotFound)
				return
			}
			next(w, r)
		}
	}
	mux.HandleFunc("GET /uploads/{id}", known(func(w http.ResponseWriter, r *http.Request) { show(w, r.PathValue("id")) }))
	mux.HandleFunc("DELETE /uploads/{id}", known(func(_ http.ResponseWriter, r *http.Request) { delete(s.uploads, r.PathValue("id")) }))
	mux.HandleFunc("PUT /uploads/{id}/parts/{number}", known(func(_ http.ResponseWriter, r *http.Request) {
		number, _ := strconv.Atoi(r.PathValue("number"))
		s.uploads[r.PathValue("id")][number], _ = io.ReadAll(r.Body)
		s.puts++
	}))
	mux.HandleFunc("POST /uploads/{id}/complete", known(func(_ http.ResponseWriter, r *http.Request) {
		var whole []byte
		for number := range parts(r.PathValue("id")) {
			whole = append(whole, s.uploads[r.PathValue("id")][number+1]...)
		}
		s.demos = append(s.demos, whole)
	}))
	mux.ServeHTTP(w, r)
}

func setUp(t *testing.T) (*fakeServer, *Client, func(name string, content []byte) File) {
	t.Helper()
	fake := &fakeServer{uploads: map[string]map[int][]byte{}, sizes: map[string]int64{}}
	server := httptest.NewServer(fake)
	t.Cleanup(server.Close)
	folder := t.TempDir()
	settings, err := Load(filepath.Join(t.TempDir(), "settings", "sender.json"))
	if err != nil {
		t.Fatal(err)
	}
	settings.Server, settings.Token, settings.Folder = server.URL, "csu_test", folder
	client := NewClient(settings, t.Logf)
	client.Wait = func(ctx context.Context, _ time.Duration) error { return ctx.Err() }
	return fake, client, func(name string, content []byte) File {
		path := filepath.Join(folder, name)
		if err := os.WriteFile(path, content, 0o600); err != nil {
			t.Fatal(err)
		}
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		return File{Path: path, Size: info.Size(), At: info.ModTime()}
	}
}

func noise(size int) []byte {
	content := make([]byte, size)
	random := rand.New(rand.NewPCG(1, 2))
	for i := range content {
		content[i] = byte(random.Uint32())
	}
	return content
}

func unzipped(t *testing.T, content []byte) []byte {
	t.Helper()
	reader, err := gzip.NewReader(bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	whole, err := io.ReadAll(reader)
	if err != nil {
		t.Fatal(err)
	}
	return whole
}

func TestSendAll(t *testing.T) {
	fake, client, write := setUp(t)
	ctx := context.Background()
	content := noise(2*testPartSize + 100)
	demo, bad := write("match.dem", content), write("bad.dem", []byte("x"))
	fake.failures = 5
	if err := client.SendAll(ctx, []File{demo, bad}); err != nil {
		t.Fatal(err)
	}
	if len(fake.demos) != 1 || !bytes.Equal(unzipped(t, fake.demos[0]), content) {
		t.Fatalf("got %d demos, want the one that was written", len(fake.demos))
	}

	// What is done, sent or refused, is remembered by the next run.
	again, err := Load(client.Settings.path)
	if err != nil || !again.Sent[demo.Key()] || !again.Sent[bad.Key()] || len(again.Started) != 0 || !again.Ready() {
		t.Errorf("remembered %+v, %v", again, err)
	}

	// Parts that would be too small for the storage once compressed.
	empty := make([]byte, 2*testPartSize)
	if err := client.SendAll(ctx, []File{write("empty.dem", empty)}); err != nil {
		t.Fatal(err)
	}
	if len(fake.demos) != 2 || !bytes.Equal(fake.demos[1], empty) {
		t.Error("want this one sent without compression")
	}

	fake.revoked = true
	if err := client.SendAll(ctx, []File{write("late.dem", content)}); !errors.Is(err, ErrRevoked) {
		t.Errorf("got %v with a revoked token", err)
	}
}

func TestSendGoesOnAfterTheProgramWasClosed(t *testing.T) {
	fake, client, write := setUp(t)
	content := noise(3 * testPartSize)
	demo := write("match.dem", content)
	ctx, stop := context.WithCancel(context.Background())
	client.Wait = func(context.Context, time.Duration) error { stop(); return ctx.Err() }
	// The connection is cut for good after the first part.
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fake.puts == 1 {
			panic(http.ErrAbortHandler)
		}
		fake.ServeHTTP(w, r)
	}))
	defer server.Close()
	working := client.Settings.Server
	client.Settings.Server = server.URL
	if err := client.SendAll(ctx, []File{demo}); !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v, want the program closed", err)
	}

	settings, err := Load(client.Settings.path)
	if err != nil {
		t.Fatal(err)
	}
	settings.Server = working
	next := NewClient(settings, t.Logf)
	if err := next.SendAll(context.Background(), []File{demo}); err != nil {
		t.Fatal(err)
	}
	if fake.puts != 3 || len(fake.names) != 1 || len(fake.demos) != 1 || !bytes.Equal(unzipped(t, fake.demos[0]), content) {
		t.Errorf("sent %d parts of %d uploads, want 3 of one", fake.puts, len(fake.names))
	}

	// An upload the server forgot starts over.
	settings.Started[demo.Key()] = Started{ID: "gone", Gzip: true}
	if err := next.Send(context.Background(), demo); err != nil || len(fake.demos) != 2 {
		t.Errorf("got %v and %d demos", err, len(fake.demos))
	}
}

func TestSettled(t *testing.T) {
	_, client, write := setUp(t)
	folder := Folder{Path: client.Settings.Folder}
	start := time.Now()
	names := func(after time.Duration) []string {
		files, err := folder.Settled(client.Settings.Sent, start.Add(after))
		if err != nil {
			t.Fatal(err)
		}
		names := []string{}
		for _, file := range files {
			names = append(names, file.Name())
		}
		return names
	}
	archive := func(entries ...string) []byte {
		var content bytes.Buffer
		writer := zip.NewWriter(&content)
		for _, name := range entries {
			if _, err := writer.Create(name); err != nil {
				t.Fatal(err)
			}
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		return content.Bytes()
	}
	write("a.dem", []byte("half"))
	write("b.dem.zst", []byte("b"))
	write("match.zip", archive("match.dem"))
	write("photos.zip", archive("holidays.jpg"))
	write("mixed.zip", archive("match.dem", "letter.pdf"))
	write("broken.zip", []byte("zip"))
	write("a.dem.info", []byte("i"))
	write("photos.7z", []byte("7"))
	write("empty.dem", nil)

	if got := names(0); len(got) != 0 {
		t.Errorf("got %v at once, want nothing", got)
	}
	write("a.dem", []byte("whole demo"))
	if got := names(settleTime); !slices.Equal(got, []string{"b.dem.zst", "match.zip"}) {
		t.Errorf("got %v while a.dem is written", got)
	}
	if got := names(2 * settleTime); !slices.Equal(got, []string{"a.dem", "b.dem.zst", "match.zip"}) {
		t.Errorf("got %v at the end", got)
	}
	files, _ := folder.Settled(nil, start.Add(2*settleTime))
	client.Settings.Sent[files[0].Key()] = true
	if got := names(3 * settleTime); slices.Contains(got, "a.dem") {
		t.Errorf("got %v, want a.dem left out once sent", got)
	}
}

func TestPlayedAt(t *testing.T) {
	at := time.Date(2026, 1, 20, 8, 0, 0, 0, time.Local)
	for name, want := range map[string]time.Time{
		"2026-01-11_19-05-30_de_ancient.dem":       time.Date(2026, 1, 11, 19, 5, 30, 0, time.Local),
		"auto0-20260111-190530-de_ancient.dem.zst": time.Date(2026, 1, 11, 19, 5, 30, 0, time.Local),
		"2026-13-45_19-05-30.dem":                  at,
		"match.dem":                                at,
	} {
		if got := (File{Path: name, At: at}).PlayedAt(); !got.Equal(want) {
			t.Errorf("%s: got %v, want %v", name, got, want)
		}
	}
}

func TestParseCode(t *testing.T) {
	server, token, err := ParseCode(" https://example.test/api/#csu_a \n")
	if err != nil || server != "https://example.test/api" || token != "csu_a" {
		t.Errorf("got %q %q %v", server, token, err)
	}
	for _, code := range []string{"", "csu_a", "https://example.test", "example.test#csu_a", "file:///a#csu_a"} {
		if _, _, err := ParseCode(code); err == nil {
			t.Errorf("%q was accepted", code)
		}
	}
}
