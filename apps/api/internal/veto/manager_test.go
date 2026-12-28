package veto

import (
	"testing"
	"time"
)

func TestEvictOlderThanRemovesExpiredSessions(t *testing.T) {
	manager := NewManager()
	session, err := manager.CreateSession(FormatBO1, OrderAlternate, "A", "B", []string{"m1", "m2"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	manager.evictOlderThan(session.CreatedAt().Add(25*time.Hour), sessionExpiry)

	if _, ok := manager.Get(session.ID()); ok {
		t.Fatal("expected the session to have been evicted")
	}
}

func TestEvictOlderThanKeepsFreshSessions(t *testing.T) {
	manager := NewManager()
	session, err := manager.CreateSession(FormatBO1, OrderAlternate, "A", "B", []string{"m1", "m2"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	manager.evictOlderThan(session.CreatedAt().Add(time.Hour), sessionExpiry)

	if _, ok := manager.Get(session.ID()); !ok {
		t.Fatal("expected the session to still be present")
	}
}
