// Package access decides who can see and change what.
//
// Administrators can do everything. Everyone else signs in with Steam and
// acts through their teams: captains and coaches manage, players read. A
// demo, an opponent or a player is visible to the teams it was added to.
package access

import (
	"context"
	"net/http"
	"strconv"
	"strings"

	"github.com/wbach/cs-analyser/apps/api/internal/auth"
)

// Viewer is the person behind a request. The zero value is an anonymous one,
// who sees nothing but public pages.
type Viewer struct {
	Admin   bool
	SteamID int64
}

func (v Viewer) SignedIn() bool {
	return v.Admin || v.SteamID != 0
}

// DemoFilter is the second argument of the SQL function can_see_demo.
func (v Viewer) DemoFilter() *int64 {
	if v.Admin {
		return nil
	}
	return &v.SteamID
}

type contextKey int

const (
	viewerKey contextKey = iota
	playerFilterKey
)

func WithViewer(ctx context.Context, viewer Viewer) context.Context {
	return context.WithValue(ctx, viewerKey, viewer)
}

func FromContext(ctx context.Context) Viewer {
	viewer, _ := ctx.Value(viewerKey).(Viewer)
	return viewer
}

// Identify reads who is calling. It never refuses a request: a missing or
// expired token makes an anonymous viewer.
func Identify(secret []byte) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if claims, err := auth.Parse(secret, token); err == nil {
				r = r.WithContext(WithViewer(r.Context(), viewerOf(claims)))
			}
			next.ServeHTTP(w, r)
		})
	}
}

func viewerOf(claims *auth.Claims) Viewer {
	switch claims.Scope {
	case auth.ScopeAdmin:
		return Viewer{Admin: true}
	case auth.ScopePlayer:
		steamID, err := strconv.ParseInt(claims.SteamID, 10, 64)
		if err != nil {
			return Viewer{}
		}
		return Viewer{SteamID: steamID}
	}
	return Viewer{}
}
