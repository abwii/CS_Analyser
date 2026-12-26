package auth

import "net/http"

// SecurityHeaders sets a small set of response headers that cost nothing and
// have no legitimate reason to be absent on a JSON/SSE/WebSocket API: it
// doesn't render HTML, so it should never be framed, sniffed as something
// else, or leak full referrer URLs (which can carry tokens in query params,
// e.g. the Steam OpenID callback) to third-party Referer headers.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}
