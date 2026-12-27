package admin

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/auth"
)

type userInput struct {
	Email    string `json:"email"`
	Role     string `json:"role"`
	Password string `json:"password"`
}

func NewCreateUserHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input userInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Email == "" || input.Role == "" || input.Password == "" {
			http.Error(w, "email, role and password are required", http.StatusBadRequest)
			return
		}

		hash, err := auth.HashPassword(input.Password)
		if err != nil {
			log.Printf("failed to hash password: %v", err)
			http.Error(w, "failed to create user", http.StatusInternalServerError)
			return
		}

		var id int64
		var createdAt time.Time
		row := pool.QueryRow(
			r.Context(),
			"INSERT INTO admin_users (email, role, password_hash) VALUES ($1, $2, $3) RETURNING id, created_at",
			input.Email,
			input.Role,
			hash,
		)
		if err := row.Scan(&id, &createdAt); err != nil {
			log.Printf("failed to create user: %v", err)
			http.Error(w, "failed to create user", http.StatusInternalServerError)
			return
		}

		w.WriteHeader(http.StatusCreated)
		writeJSON(w, User{ID: strconv.FormatInt(id, 10), Email: input.Email, Role: input.Role, CreatedAt: createdAt})
	}
}

// NewUpdateUserHandler updates email/role, and the password only if a new
// one is supplied - an empty password in the request leaves the existing
// hash untouched rather than wiping it.
func NewUpdateUserHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		var input userInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Email == "" || input.Role == "" {
			http.Error(w, "email and role are required", http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		if input.Role != roleAdmin {
			last, err := isLastAdmin(ctx, pool, id)
			if err != nil {
				log.Printf("failed to count admin users: %v", err)
				http.Error(w, "failed to update user", http.StatusInternalServerError)
				return
			}
			if last {
				http.Error(w, "cannot demote the last admin account", http.StatusBadRequest)
				return
			}
		}

		var row pgx.Row
		if input.Password != "" {
			hash, err := auth.HashPassword(input.Password)
			if err != nil {
				log.Printf("failed to hash password: %v", err)
				http.Error(w, "failed to update user", http.StatusInternalServerError)
				return
			}
			row = pool.QueryRow(
				ctx,
				"UPDATE admin_users SET email = $1, role = $2, password_hash = $3 WHERE id = $4 RETURNING id, created_at",
				input.Email, input.Role, hash, id,
			)
		} else {
			row = pool.QueryRow(
				ctx,
				"UPDATE admin_users SET email = $1, role = $2 WHERE id = $3 RETURNING id, created_at",
				input.Email, input.Role, id,
			)
		}

		var updatedID int64
		var createdAt time.Time
		if err := row.Scan(&updatedID, &createdAt); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "user not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to update user: %v", err)
			http.Error(w, "failed to update user", http.StatusInternalServerError)
			return
		}

		writeJSON(w, User{ID: strconv.FormatInt(updatedID, 10), Email: input.Email, Role: input.Role, CreatedAt: createdAt})
	}
}

// isLastAdmin reports whether id is the only account able to sign in.
func isLastAdmin(ctx context.Context, pool *pgxpool.Pool, id int64) (bool, error) {
	var last bool
	err := pool.QueryRow(
		ctx,
		`SELECT EXISTS(SELECT 1 FROM admin_users WHERE id = $1 AND role = $2)
			AND NOT EXISTS(SELECT 1 FROM admin_users WHERE id <> $1 AND role = $2)`,
		id, roleAdmin,
	).Scan(&last)
	return last, err
}

// NewDeleteUserHandler refuses to delete the last remaining admin account -
// not a full permission system, just a guard against locking everyone out.
func NewDeleteUserHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		last, err := isLastAdmin(ctx, pool, id)
		if err != nil {
			log.Printf("failed to count admin users: %v", err)
			http.Error(w, "failed to delete user", http.StatusInternalServerError)
			return
		}
		if last {
			http.Error(w, "cannot delete the last admin account", http.StatusBadRequest)
			return
		}

		tag, err := pool.Exec(ctx, "DELETE FROM admin_users WHERE id = $1", id)
		if err != nil {
			log.Printf("failed to delete user: %v", err)
			http.Error(w, "failed to delete user", http.StatusInternalServerError)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "user not found", http.StatusNotFound)
			return
		}

		w.WriteHeader(http.StatusNoContent)
	}
}
