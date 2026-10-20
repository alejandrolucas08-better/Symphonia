package user

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"
)

func profilePhotoDir() string { if dir := strings.TrimSpace(os.Getenv("PROFILE_PHOTO_DIR")); dir != "" { return dir }; return "data/profile-photos" }

func (r *Repository) ProfilePhotoPath(key string) string {
	if key == "" || filepath.Base(key) != key { return "" }
	return filepath.Join(profilePhotoDir(), key)
}

func (r *Repository) ReplaceProfilePhoto(ctx context.Context, id int64, key string) (string, error) {
	tx, err := r.db.Begin(ctx); if err != nil { return "", err }; defer tx.Rollback(ctx)
	var oldKey string
	if err = tx.QueryRow(ctx, `SELECT COALESCE(profile_photo_key,'') FROM users WHERE id=$1 FOR UPDATE`, id).Scan(&oldKey); err != nil { if errors.Is(err, pgx.ErrNoRows) { return "", ErrUserNotFound }; return "", err }
	if _, err = tx.Exec(ctx, `UPDATE users SET profile_photo_key=$1, profile_photo_url=$2, updated_at=NOW() WHERE id=$3`, key, "/api/profile/photo", id); err != nil { return "", err }
	return oldKey, tx.Commit(ctx)
}

func (r *Repository) ProfilePhoto(ctx context.Context, id int64) (string, error) {
	var key string
	err := r.db.QueryRow(ctx, `SELECT COALESCE(profile_photo_key,'') FROM users WHERE id=$1`, id).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) || key == "" { return "", errors.New("profile photo not found") }
	return key, err
}
