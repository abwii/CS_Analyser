package admin

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/auth"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

const testPassword = "a-long-test-password"

func loginStatus(pool *pgxpool.Pool, email, password string) int {
	body := `{"email":"` + email + `","password":"` + password + `"}`
	recorder := httptest.NewRecorder()
	handler := NewLoginHandler(pool, []byte("test-secret"), time.Hour)
	handler(recorder, httptest.NewRequest(http.MethodPost, "/auth/login", strings.NewReader(body)))
	return recorder.Code
}

func insertUser(t *testing.T, pool *pgxpool.Pool, email, role string) string {
	t.Helper()
	hash, err := auth.HashPassword(testPassword)
	if err != nil {
		t.Fatal(err)
	}
	var id string
	err = pool.QueryRow(
		context.Background(),
		"INSERT INTO admin_users (email, role, password_hash) VALUES ($1, $2, $3) RETURNING id::text",
		email, role, hash,
	).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestFreshDatabaseHasNoDefaultAccounts(t *testing.T) {
	pool := testdb.New(t)
	var count int
	if err := pool.QueryRow(context.Background(), "SELECT count(*) FROM admin_users").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("expected no account after migrations, got %d", count)
	}
}

func TestEnsureInitialAdmin(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()

	if err := EnsureInitialAdmin(ctx, pool, "owner@example.com", "short"); err == nil {
		t.Fatal("expected a short password to be rejected")
	}
	if err := EnsureInitialAdmin(ctx, pool, "owner@example.com", testPassword); err != nil {
		t.Fatal(err)
	}
	if code := loginStatus(pool, "owner@example.com", testPassword); code != http.StatusOK {
		t.Fatalf("expected the initial admin to sign in, got %d", code)
	}

	if err := EnsureInitialAdmin(ctx, pool, "owner@example.com", "another-long-password"); err != nil {
		t.Fatal(err)
	}
	if code := loginStatus(pool, "owner@example.com", testPassword); code != http.StatusOK {
		t.Fatalf("expected the existing password to be kept, got %d", code)
	}
}

func TestLoginRejectsNonAdminRoles(t *testing.T) {
	pool := testdb.New(t)
	insertUser(t, pool, "analyst@example.com", "analyst")
	if code := loginStatus(pool, "analyst@example.com", testPassword); code != http.StatusForbidden {
		t.Fatalf("expected 403 for a non-admin role, got %d", code)
	}
}

func TestLastAdminCannotBeRemovedOrDemoted(t *testing.T) {
	pool := testdb.New(t)
	adminID := insertUser(t, pool, "owner@example.com", roleAdmin)
	insertUser(t, pool, "analyst@example.com", "analyst")

	remove := httptest.NewRequest(http.MethodDelete, "/admin/users/"+adminID, nil)
	remove.SetPathValue("id", adminID)
	recorder := httptest.NewRecorder()
	NewDeleteUserHandler(pool)(recorder, remove)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("delete: expected 400, got %d", recorder.Code)
	}

	demote := httptest.NewRequest(http.MethodPut, "/admin/users/"+adminID, strings.NewReader(`{"email":"owner@example.com","role":"analyst"}`))
	demote.SetPathValue("id", adminID)
	recorder = httptest.NewRecorder()
	NewUpdateUserHandler(pool)(recorder, demote)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("demote: expected 400, got %d", recorder.Code)
	}
}
