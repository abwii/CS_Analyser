package veto

import (
	"sync"
	"time"

	"github.com/google/uuid"
)

// sessionExpiry bounds how long a veto session - and its full pick/ban
// history - stays in memory. Sessions are never removed otherwise, so
// without this a long-running instance accumulates one forever per
// session ever created. A day is generous: by then the match a session
// was created for has long since been decided.
const sessionExpiry = 24 * time.Hour

type Manager struct {
	mu       sync.RWMutex
	sessions map[uuid.UUID]*Session
}

func NewManager() *Manager {
	m := &Manager{sessions: make(map[uuid.UUID]*Session)}
	go m.evictExpiredSessions()
	return m
}

func (m *Manager) evictExpiredSessions() {
	for range time.Tick(10 * time.Minute) {
		m.evictOlderThan(time.Now(), sessionExpiry)
	}
}

// evictOlderThan does the actual sweep, taking "now" as a parameter so
// tests can check it without waiting on the real clock or the ticker.
func (m *Manager) evictOlderThan(now time.Time, expiry time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for id, session := range m.sessions {
		if now.Sub(session.CreatedAt()) > expiry {
			delete(m.sessions, id)
		}
	}
}

func (m *Manager) CreateSession(format Format, order Order, teamA, teamB string, maps []string) (*Session, error) {
	session, err := newSession(format, order, teamA, teamB, maps)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	m.sessions[session.ID()] = session
	m.mu.Unlock()

	return session, nil
}

func (m *Manager) Get(id uuid.UUID) (*Session, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	session, ok := m.sessions[id]
	return session, ok
}
