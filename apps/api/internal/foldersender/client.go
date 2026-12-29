package foldersender

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
)

const (
	// stallTime is how long a request can stay still before it is sent again.
	stallTime = time.Minute
	maxWait   = time.Minute
	// failedPause is how long a file that could not be sent is left alone.
	failedPause = 10 * time.Minute
	// minPartSize is what the storage asks of every part but the last one.
	minPartSize   = 5 << 20
	maxAnswerSize = 64 << 10
)

// ErrRevoked means that the token no longer works.
var ErrRevoked = errors.New("the connection code was revoked")

var (
	errChanged  = errors.New("the file changed while it was being sent")
	errTooSmall = errors.New("a part is too small once compressed")
)

// Refused is an answer that sending again would not change.
type Refused struct {
	Status  int
	Message string
}

func (r Refused) Error() string {
	return r.Message
}

// Destination is the team and the type of match behind a token.
type Destination struct {
	TeamName  string `json:"teamName"`
	MatchType string `json:"matchType"`
}

type progress struct {
	ID       string `json:"id"`
	PartSize int64  `json:"partSize"`
	Parts    int    `json:"parts"`
	Received []int  `json:"received"`
}

// Client sends demos in parts, and goes on after a cut.
type Client struct {
	Settings *Settings
	// Log tells the person in front of the screen what is going on.
	Log func(format string, args ...any)
	// Wait pauses before another attempt.
	Wait func(ctx context.Context, delay time.Duration) error

	http *http.Client
	// failedAt is when each file last failed, by key.
	failedAt map[string]time.Time
}

func NewClient(settings *Settings, log func(format string, args ...any)) *Client {
	return &Client{
		Settings: settings, Log: log, Wait: Sleep, failedAt: map[string]time.Time{},
		// The token must not follow a redirection to another server.
		http: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
}

// Sleep pauses until the context ends.
func Sleep(ctx context.Context, delay time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(delay):
		return nil
	}
}

// movingReader calls moved each time some of the body leaves.
type movingReader struct {
	io.Reader
	moved func()
}

func (m movingReader) Read(buffer []byte) (int, error) {
	m.moved()
	return m.Reader.Read(buffer)
}

func (c *Client) request(ctx context.Context, method, path string, body []byte, answer any) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stalled := time.AfterFunc(stallTime, cancel)
	defer stalled.Stop()
	request, err := http.NewRequestWithContext(ctx, method, c.Settings.Server+path, movingReader{bytes.NewReader(body), func() { stalled.Reset(stallTime) }})
	if err != nil {
		return err
	}
	request.ContentLength = int64(len(body))
	if len(body) == 0 {
		request.Body = http.NoBody
	}
	request.Header.Set("Authorization", "Bearer "+c.Settings.Token)
	response, err := c.http.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	content, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerSize))
	if err != nil {
		return err
	}
	switch message := strings.TrimSpace(string(content)); {
	case response.StatusCode == http.StatusUnauthorized:
		return ErrRevoked
	case response.StatusCode >= 500, response.StatusCode == http.StatusTooManyRequests, response.StatusCode == http.StatusRequestTimeout:
		return fmt.Errorf("the server answered %d: %s", response.StatusCode, message)
	case response.StatusCode >= 300:
		if message == "" || response.StatusCode < 400 {
			message = "the server answered " + response.Status
		}
		return Refused{Status: response.StatusCode, Message: message}
	case answer != nil:
		return json.Unmarshal(content, answer)
	}
	return nil
}

// insist repeats a request until the server answers it.
func (c *Client) insist(ctx context.Context, method, path string, body []byte, answer any) error {
	for delay := time.Second; ; delay = min(2*delay, maxWait) {
		err := c.request(ctx, method, path, body, answer)
		var refused Refused
		if err == nil || errors.Is(err, ErrRevoked) || errors.As(err, &refused) {
			if delay > time.Second && err == nil {
				c.Log("Connected again")
			}
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if delay == time.Second {
			c.Log("The server cannot be reached, trying again until it can: %v", err)
		}
		if err := c.Wait(ctx, delay); err != nil {
			return err
		}
	}
}

// Destination asks where the demos of this token go.
func (c *Client) Destination(ctx context.Context) (Destination, error) {
	var destination Destination
	err := c.request(ctx, http.MethodGet, "/uploads/destination", nil, &destination)
	return destination, err
}

// Send sends a demo, or what is left of it. Both the server and the settings
// remember where it stands, so the program can be closed at any time.
func (c *Client) Send(ctx context.Context, file File) error {
	// Archives are compressed already.
	compress := strings.HasSuffix(strings.ToLower(file.Path), ".dem")
	err := c.send(ctx, file, compress)
	if errors.Is(err, errTooSmall) {
		err = c.send(ctx, file, false)
	}
	return err
}

func (c *Client) send(ctx context.Context, file File, compress bool) error {
	opened, err := os.Open(file.Path)
	if err != nil {
		return err
	}
	defer func() { _ = opened.Close() }()

	state, err := c.open(ctx, file, compress)
	if err != nil {
		return err
	}
	compress = c.Settings.Started[file.Key()].Gzip
	path := "/uploads/" + state.ID
	last := time.Now()
	for number := 1; number <= state.Parts; number++ {
		if slices.Contains(state.Received, number) {
			continue
		}
		start := int64(number-1) * state.PartSize
		part, err := io.ReadAll(io.NewSectionReader(opened, start, min(state.PartSize, file.Size-start)))
		if err != nil {
			return err
		}
		if compress {
			if part, err = gzipped(part); err != nil {
				return err
			}
			if number < state.Parts && len(part) < minPartSize {
				return errors.Join(errTooSmall, c.giveUp(ctx, file, path))
			}
		}
		if err := c.insist(ctx, http.MethodPut, fmt.Sprintf("%s/parts/%d", path, number), part, nil); err != nil {
			return err
		}
		if time.Since(last) > 10*time.Second && number < state.Parts {
			last = time.Now()
			c.Log("  %d%%", 100*number/state.Parts)
		}
	}
	info, err := os.Stat(file.Path)
	if err != nil {
		return err
	}
	if info.Size() != file.Size || !info.ModTime().Equal(file.At) {
		return errors.Join(errChanged, c.giveUp(ctx, file, path))
	}
	if err := c.insist(ctx, http.MethodPost, path+"/complete", nil, nil); err != nil {
		return err
	}
	return c.finish(file)
}

// open goes on with the upload of this file, or starts one.
func (c *Client) open(ctx context.Context, file File, compress bool) (progress, error) {
	var state progress
	if started, ok := c.Settings.Started[file.Key()]; ok {
		err := c.insist(ctx, http.MethodGet, "/uploads/"+started.ID, nil, &state)
		if err == nil {
			return state, nil
		}
		// The server forgets unfinished uploads after two days.
		var refused Refused
		if !errors.As(err, &refused) || refused.Status != http.StatusNotFound {
			return state, err
		}
	}
	input, err := json.Marshal(map[string]any{
		"fileName": file.Name(), "size": file.Size, "gzip": compress, "playedAt": file.PlayedAt().Format(time.RFC3339),
	})
	if err != nil {
		return state, err
	}
	if err := c.insist(ctx, http.MethodPost, "/uploads", input, &state); err != nil {
		return state, err
	}
	c.Settings.Started[file.Key()] = Started{ID: state.ID, Gzip: compress}
	return state, c.Settings.Save()
}

func (c *Client) giveUp(ctx context.Context, file File, path string) error {
	delete(c.Settings.Started, file.Key())
	return errors.Join(c.insist(ctx, http.MethodDelete, path, nil, nil), c.Settings.Save())
}

func (c *Client) finish(file File) error {
	delete(c.Settings.Started, file.Key())
	c.Settings.Sent[file.Key()] = true
	return c.Settings.Save()
}

func gzipped(part []byte) ([]byte, error) {
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	if _, err := writer.Write(part); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return compressed.Bytes(), nil
}

// SendAll sends demos one after the other. Only a revoked token or the end of
// the context stops it.
func (c *Client) SendAll(ctx context.Context, files []File) error {
	for _, file := range files {
		if failed, ok := c.failedAt[file.Key()]; ok && time.Since(failed) < failedPause {
			continue
		}
		c.Log("Sending %s (%d MB)", file.Name(), max(1, file.Size/1e6))
		err := c.Send(ctx, file)
		var refused Refused
		switch {
		case err == nil:
			c.Log("Sent %s", file.Name())
		case errors.Is(err, ErrRevoked) || ctx.Err() != nil:
			return err
		case errors.As(err, &refused) && refused.Status == http.StatusBadRequest:
			// The same file would be refused again.
			c.Log("%s was refused: %v", file.Name(), err)
			if err := c.finish(file); err != nil {
				return err
			}
		default:
			c.failedAt[file.Key()] = time.Now()
			c.Log("%s was not sent, it is tried again later: %v", file.Name(), err)
		}
	}
	return nil
}
