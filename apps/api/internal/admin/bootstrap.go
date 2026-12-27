package admin

import (
	"context"
	"errors"
	"log"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/auth"
)

// roleAdmin is the only role allowed to sign in to the admin console.
const roleAdmin = "admin"

const minInitialPasswordLength = 12

// EnsureInitialAdmin creates the first admin account from configuration when
// the database has none. Once an admin exists it does nothing, so changing
// the configured password later never overwrites a real account.
func EnsureInitialAdmin(ctx context.Context, pool *pgxpool.Pool, email, password string) error {
	var exists bool
	if err := pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM admin_users WHERE role = $1)", roleAdmin).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	if email == "" || password == "" {
		log.Print("no admin account exists: set ADMIN_EMAIL and ADMIN_PASSWORD to create the first one")
		return nil
	}
	if len(password) < minInitialPasswordLength {
		return errors.New("ADMIN_PASSWORD must be at least 12 characters")
	}

	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	_, err = pool.Exec(
		ctx,
		`INSERT INTO admin_users (email, role, password_hash) VALUES ($1, $2, $3)
		 ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
		email, roleAdmin, hash,
	)
	return err
}
