package user

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrEmailTaken      = errors.New("email already registered")
	ErrInvalidEmail    = errors.New("invalid email format")
	ErrPasswordTooWeak = errors.New("password must be at least 8 characters")
	ErrUserNotFound    = errors.New("user not found")
	ErrPasswordMissing = errors.New("account has no password")
)

var emailRegex = regexp.MustCompile(`^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$`)

type User struct {
	ID              int64      `json:"id"`
	Name            string     `json:"name"`
	Email           string     `json:"email"`
	PasswordHash    string     `json:"-"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
	EmailVerifiedAt *time.Time `json:"email_verified_at"`
	AuthVersion     int        `json:"-"`
	HasPassword     bool       `json:"has_password"`
	GoogleLinked    bool       `json:"google_linked"`
	Bio             string     `json:"bio"`
	Phone           string     `json:"phone"`
	ProfilePhotoKey string     `json:"profile_photo_key,omitempty"`
	ProfilePhotoURL string     `json:"profile_photo_url,omitempty"`
}

func ValidateEmail(email string) bool {
	return emailRegex.MatchString(email)
}

type Repository struct {
	db *pgxpool.Pool
}

func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{db: db}
}

func (r *Repository) Create(ctx context.Context, name, email, password string) (*User, error) {
	if !ValidateEmail(email) {
		return nil, ErrInvalidEmail
	}
	if len(password) < 8 || len(password) > 72 {
		return nil, ErrPasswordTooWeak
	}

	var exists bool
	err := r.db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(email) = LOWER($1))", email).Scan(&exists)
	if err != nil {
		return nil, fmt.Errorf("check email: %w", err)
	}
	if exists {
		return nil, ErrEmailTaken
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	user := &User{}
	err = r.db.QueryRow(ctx,
		`INSERT INTO users (name, email, password_hash)
		 VALUES ($1, LOWER($2), $3)
		 RETURNING id, name, email, created_at, updated_at`,
		name, email, string(hash),
	).Scan(&user.ID, &user.Name, &user.Email, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		return nil, fmt.Errorf("insert user: %w", err)
	}

	user.PasswordHash = string(hash)
	user.HasPassword = true
	return user, nil
}

func (r *Repository) FindByEmail(ctx context.Context, email string) (*User, error) {
	user := &User{}
	err := r.db.QueryRow(ctx,
		`SELECT id, name, email, COALESCE(password_hash, ''), created_at, updated_at, email_verified_at, auth_version, bio, phone, COALESCE(profile_photo_key,''), COALESCE(profile_photo_url,''),
			 EXISTS(SELECT 1 FROM oauth_identities WHERE provider='google' AND user_id=users.id)
		 FROM users WHERE LOWER(email) = LOWER($1)`,
		email,
	).Scan(&user.ID, &user.Name, &user.Email, &user.PasswordHash, &user.CreatedAt, &user.UpdatedAt, &user.EmailVerifiedAt, &user.AuthVersion, &user.Bio, &user.Phone, &user.ProfilePhotoKey, &user.ProfilePhotoURL, &user.GoogleLinked)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("find user by email: %w", err)
	}
	user.HasPassword = user.PasswordHash != ""
	return user, nil
}

func (r *Repository) FindByID(ctx context.Context, id int64) (*User, error) {
	user := &User{}
	err := r.db.QueryRow(ctx,
		`SELECT id, name, email, COALESCE(password_hash, ''), created_at, updated_at, email_verified_at, auth_version, bio, phone, COALESCE(profile_photo_key,''), COALESCE(profile_photo_url,''),
			 EXISTS(SELECT 1 FROM oauth_identities WHERE provider='google' AND user_id=users.id)
		 FROM users WHERE id = $1`, id,
	).Scan(&user.ID, &user.Name, &user.Email, &user.PasswordHash, &user.CreatedAt, &user.UpdatedAt, &user.EmailVerifiedAt, &user.AuthVersion, &user.Bio, &user.Phone, &user.ProfilePhotoKey, &user.ProfilePhotoURL, &user.GoogleLinked)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("find user by id: %w", err)
	}
	user.HasPassword = user.PasswordHash != ""
	return user, nil
}

func (r *Repository) UpdateProfile(ctx context.Context, id int64, name, bio, phone string) (*User, error) {
	name, bio, phone = strings.TrimSpace(name), strings.TrimSpace(bio), strings.TrimSpace(phone)
	if len([]rune(name)) < 1 || len([]rune(name)) > 60 || len([]rune(bio)) > 500 || len([]rune(phone)) > 30 {
		return nil, errors.New("invalid profile")
	}
	u := &User{}
	err := r.db.QueryRow(ctx, `UPDATE users SET name=$1,bio=$2,phone=$3,updated_at=NOW() WHERE id=$4
		RETURNING id,name,email,COALESCE(password_hash,''),created_at,updated_at,email_verified_at,auth_version,bio,phone,COALESCE(profile_photo_key,''),COALESCE(profile_photo_url,'')`, name, bio, phone, id).
		Scan(&u.ID, &u.Name, &u.Email, &u.PasswordHash, &u.CreatedAt, &u.UpdatedAt, &u.EmailVerifiedAt, &u.AuthVersion, &u.Bio, &u.Phone, &u.ProfilePhotoKey, &u.ProfilePhotoURL)
	if errors.Is(err, pgx.ErrNoRows) { return nil, ErrUserNotFound }
	if err != nil { return nil, fmt.Errorf("update profile: %w", err) }
	u.HasPassword = u.PasswordHash != ""
	return u, nil
}

func (u *User) CheckPassword(password string) bool {
	err := bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password))
	return err == nil
}
