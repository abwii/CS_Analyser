// Package discord tells a team, in a channel it chose, that a demo is ready,
// that a match is coming and that notes are waiting.
package discord

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const sendTimeout = 5 * time.Second

// errRefused is returned when Discord will never accept the address again.
var errRefused = errors.New("this webhook no longer exists on Discord")

// webhookPath is what follows the host in the address of a webhook, with an
// optional version of the API.
var webhookPath = regexp.MustCompile(`^/api/(?:v\d{1,2}/)?webhooks/(\d{15,25})/([A-Za-z0-9_-]{40,120})/?$`)

var hosts = map[string]bool{"discord.com": true, "discordapp.com": true, "ptb.discord.com": true, "canary.discord.com": true}

// parseWebhook accepts the address of a webhook of Discord and nothing else:
// the server calls it, so any other address would let a user reach what the
// server can.
func parseWebhook(raw string) (string, error) {
	invalid := errors.New("this is not the address of a Discord webhook: it starts with https://discord.com/api/webhooks/")
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.User != nil || !hosts[strings.ToLower(parsed.Host)] {
		return "", invalid
	}
	parts := webhookPath.FindStringSubmatch(parsed.Path)
	if parts == nil {
		return "", invalid
	}
	// Written again from its parts, so that nothing else of it is kept.
	return "https://discord.com/api/webhooks/" + parts[1] + "/" + parts[2], nil
}

type sender struct{ client *http.Client }

func newSender() sender {
	return sender{&http.Client{
		Timeout: sendTimeout,
		// Discord never sends a webhook elsewhere.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (s sender) send(ctx context.Context, webhook, text string) error {
	body, err := json.Marshal(map[string]any{
		"content": text,
		// A name can never notify the whole channel.
		"allowed_mentions": map[string]any{"parse": []string{}},
		// No preview of the links: it would cover the message.
		"flags": 4,
	})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, webhook, bytes.NewReader(body))
	if err != nil {
		return errors.New("invalid webhook")
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := s.client.Do(request)
	if err != nil {
		// The error of the client holds the address, which must not be logged.
		var failure *url.Error
		if errors.As(err, &failure) {
			err = failure.Err
		}
		return fmt.Errorf("failed to reach Discord: %w", err)
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<16))
	switch {
	case response.StatusCode < 300:
		return nil
	case response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden:
		return errRefused
	}
	return fmt.Errorf("unexpected answer from Discord: %d", response.StatusCode)
}

// Webhook is a channel chosen by the administrator rather than by a team.
type Webhook struct {
	sender  sender
	address string
}

func NewWebhook(raw string) (Webhook, error) {
	address, err := parseWebhook(raw)
	return Webhook{sender: newSender(), address: address}, err
}

func (w Webhook) Send(ctx context.Context, text string) error {
	return w.sender.send(ctx, w.address, text)
}
