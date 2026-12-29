// Package foldersender watches a folder and sends the demos put in it. It runs
// on the computer of a captain or coach, not on the server.
package foldersender

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// Settings is what the program remembers from one run to the next.
type Settings struct {
	Server string `json:"server"`
	Token  string `json:"token"`
	Folder string `json:"folder"`
	// Sent are the files that are done, whether they were sent or refused.
	Sent map[string]bool `json:"sent"`
	// Started are the uploads to go on with, by file.
	Started map[string]Started `json:"started"`

	path string
}

type Started struct {
	ID   string `json:"id"`
	Gzip bool   `json:"gzip"`
}

// DefaultPath is where the settings are kept when nothing else is asked for.
func DefaultPath() (string, error) {
	folder, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(folder, "cs-analyser", "folder-sender.json"), nil
}

// Load reads the settings. They are empty before the first run.
func Load(path string) (*Settings, error) {
	settings := &Settings{path: path}
	content, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(content, settings)
	} else if errors.Is(err, os.ErrNotExist) {
		err = nil
	}
	if settings.Sent == nil {
		settings.Sent = map[string]bool{}
	}
	if settings.Started == nil {
		settings.Started = map[string]Started{}
	}
	return settings, err
}

// Ready tells whether the program was set up.
func (s *Settings) Ready() bool {
	return s.Server != "" && s.Token != "" && s.Folder != ""
}

// Save writes next to the file first, so that a crash cannot leave half of it.
func (s *Settings) Save() error {
	content, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	// The token is a secret: only its owner can read the file.
	if err := os.WriteFile(s.path+".new", content, 0o600); err != nil {
		return err
	}
	return os.Rename(s.path+".new", s.path)
}

// ParseCode splits the connection code of the site, the address of the server
// and the token.
func ParseCode(code string) (server, token string, err error) {
	server, token, _ = strings.Cut(strings.TrimSpace(code), "#")
	address, err := url.Parse(server)
	if err != nil || address.Host == "" || (address.Scheme != "https" && address.Scheme != "http") || token == "" {
		return "", "", errors.New("this is not a connection code: copy it again from the Demos page")
	}
	return strings.TrimRight(server, "/"), token, nil
}
