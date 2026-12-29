package foldersender

import (
	"archive/zip"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// settleTime is how long a file must stay the same before it is sent: until
// then it may still be downloading or being recorded.
const settleTime = 30 * time.Second

// File is a demo of the folder.
type File struct {
	Path string
	Size int64
	At   time.Time
}

func (f File) Name() string {
	return filepath.Base(f.Path)
}

// Key changes with the content of the file, as far as can be told without reading it.
func (f File) Key() string {
	return fmt.Sprintf("%s|%d|%d", f.Name(), f.Size, f.At.UnixMilli())
}

// PlayedAt reads the date in the name of the file, or takes the one of the file.
func (f File) PlayedAt() time.Time {
	if match := nameDate.FindStringSubmatch(f.Name()); match != nil {
		if date, err := time.ParseInLocation("20060102150405", strings.Join(match[1:], ""), time.Local); err == nil {
			return date
		}
	}
	return f.At
}

// nameDate is the date as most servers write it: 2026-01-11_19-00-00 or 20260111-190000.
var nameDate = regexp.MustCompile(`(20\d{2})-?(\d{2})-?(\d{2})[_-](\d{2})-?(\d{2})-?(\d{2})`)

// isDemo keeps the archives of other things out: a folder of downloads holds
// personal files too.
func isDemo(path string) bool {
	name := strings.ToLower(filepath.Base(path))
	for _, extension := range []string{".dem", ".dem.zst", ".dem.gz", ".dem.7z"} {
		if strings.HasSuffix(name, extension) {
			return true
		}
	}
	if !strings.HasSuffix(name, ".zip") {
		return false
	}
	archive, err := zip.OpenReader(path)
	if err != nil {
		return false
	}
	defer func() { _ = archive.Close() }()
	demos := 0
	for _, entry := range archive.File {
		if entry.FileInfo().IsDir() {
			continue
		}
		if !strings.EqualFold(filepath.Ext(entry.Name), ".dem") {
			return false
		}
		demos++
	}
	return demos == 1
}

// Folder finds the new demos of a folder.
type Folder struct {
	Path string
	// firstSeen is when each file was found as it is now.
	firstSeen map[string]time.Time
}

// List returns the files that are not done yet and look like demos.
func (f *Folder) List(done map[string]bool) ([]File, error) {
	entries, err := os.ReadDir(f.Path)
	if err != nil {
		return nil, err
	}
	var files []File
	for _, entry := range entries {
		// The size in the listing of a folder can be late on Windows.
		info, err := os.Stat(filepath.Join(f.Path, entry.Name()))
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			continue
		}
		file := File{Path: filepath.Join(f.Path, entry.Name()), Size: info.Size(), At: info.ModTime()}
		if !done[file.Key()] {
			files = append(files, file)
		}
	}
	return files, nil
}

// Demos returns the demos already in the folder, for the first run.
func (f *Folder) Demos(done map[string]bool) ([]File, error) {
	files, err := f.List(done)
	return slices.DeleteFunc(files, func(file File) bool { return !isDemo(file.Path) }), err
}

// Settled returns the demos that have stopped changing.
func (f *Folder) Settled(done map[string]bool, now time.Time) ([]File, error) {
	files, err := f.List(done)
	if err != nil {
		return nil, err
	}
	seen := map[string]time.Time{}
	var settled []File
	for _, file := range files {
		key := file.Key()
		first, known := f.firstSeen[key]
		if !known {
			first = now
		}
		seen[key] = first
		if now.Sub(first) >= settleTime && isDemo(file.Path) {
			settled = append(settled, file)
		}
	}
	f.firstSeen = seen
	return settled, nil
}
