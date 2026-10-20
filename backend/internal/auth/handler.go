package auth

import (
	"encoding/json"
	"errors"
	"crypto/rand"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/institucional/symphonia/backend/internal/user"
)

type Handler struct {
	users     *user.Repository
	store     *Store
	mailer    Mailer
	publicURL string
}

func NewHandler(users *user.Repository, store *Store, mailer Mailer, publicURL string) *Handler {
	return &Handler{users: users, store: store, mailer: mailer, publicURL: strings.TrimRight(publicURL, "/")}
}

type registerRequest struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}
type refreshRequest struct { RefreshToken string `json:"refresh_token"` }
type reauthenticateRequest struct { Password string `json:"password"` }
type deleteAccountRequest struct { Confirmation string `json:"confirmation"` }

type userResponse struct {
	ID            int64  `json:"id"`
	Name          string `json:"name"`
	Email         string `json:"email"`
	CreatedAt     string `json:"created_at"`
	EmailVerified bool   `json:"email_verified"`
	HasPassword   bool   `json:"has_password"`
	GoogleLinked  bool   `json:"google_linked"`
	Bio           string `json:"bio"`
	Phone         string `json:"phone"`
	ProfilePhotoKey string `json:"profile_photo_key,omitempty"`
	ProfilePhotoURL string `json:"profile_photo_url,omitempty"`
}

func sanitizeUser(u *user.User) userResponse {
	return userResponse{
		ID:            u.ID,
		Name:          u.Name,
		Email:         u.Email,
		CreatedAt:     u.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
		EmailVerified: u.EmailVerifiedAt != nil,
		HasPassword:   u.HasPassword,
		GoogleLinked:  u.GoogleLinked,
		Bio:           u.Bio,
		Phone:         u.Phone,
		ProfilePhotoKey: u.ProfilePhotoKey,
		ProfilePhotoURL: u.ProfilePhotoURL,
	}
}

func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	if !h.deliveryConfigured() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "email delivery is unavailable"})
		return
	}
	var req registerRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.TrimSpace(req.Email)

	if req.Name == "" || req.Email == "" || req.Password == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "name, email and password are required"})
		return
	}

	u, err := h.users.Create(r.Context(), req.Name, req.Email, req.Password)
	if err != nil {
		switch {
		case errors.Is(err, user.ErrEmailTaken):
			writeJSON(w, http.StatusConflict, map[string]string{"error": "email already registered"})
		case errors.Is(err, user.ErrInvalidEmail):
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid email format"})
		case errors.Is(err, user.ErrPasswordTooWeak):
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "password must be at least 8 characters"})
		default:
			log.Printf("register error: %v", err)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
		}
		return
	}

	token, err := h.store.Issue(r.Context(), u.ID, "verify_email", 24*time.Hour, 0)
	if err != nil {
		log.Printf("issue verification token: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to generate token"})
		return
	}
	if err := h.mailer.Send(r.Context(), u.Email, "Confirme seu email no Symphonia", "Confirme seu email abrindo este link (valido por 24 horas):\n"+h.publicURL+"/verify-email?token="+url.QueryEscape(token)); err != nil {
		log.Printf("send verification email: %v", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "email delivery is unavailable"})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"message": "verification email sent"})
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	req.Email = strings.TrimSpace(req.Email)

	if req.Email == "" || req.Password == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "email and password are required"})
		return
	}

	u, err := h.users.FindByEmail(r.Context(), req.Email)
	if err != nil {
		if errors.Is(err, user.ErrUserNotFound) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid email or password"})
			return
		}
		log.Printf("login error: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
		return
	}

	if !u.CheckPassword(req.Password) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid email or password"})
		return
	}
	if u.EmailVerifiedAt == nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "email not verified"})
		return
	}

	session, err := h.store.CreateSession(r.Context(), u.ID, u.AuthVersion, r.UserAgent())
	if err != nil {
		log.Printf("generate token: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to generate token"})
		return
	}

	w.Header().Set("Authorization", "Bearer "+session.AccessToken)
	w.Header().Set("X-Refresh-Token", session.RefreshToken)
	writeJSON(w, http.StatusOK, sanitizeUser(u))
}

type emailRequest struct {
	Email string `json:"email"`
}
type actionTokenRequest struct {
	Token string `json:"token"`
}
type resetPasswordRequest struct {
	Token       string `json:"token"`
	NewPassword string `json:"new_password"`
}
type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

func (h *Handler) ResendVerification(w http.ResponseWriter, r *http.Request) {
	if !h.deliveryConfigured() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "email delivery is unavailable"})
		return
	}
	var req emailRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !user.ValidateEmail(strings.TrimSpace(req.Email)) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid email format"})
		return
	}
	u, err := h.users.FindByEmail(r.Context(), req.Email)
	if err != nil && !errors.Is(err, user.ErrUserNotFound) {
		h.internalError(w, "find account", err)
		return
	}
	if err == nil && u.EmailVerifiedAt == nil {
		token, issueErr := h.store.Issue(r.Context(), u.ID, "verify_email", 24*time.Hour, time.Minute)
		if issueErr != nil && !errors.Is(issueErr, ErrTooSoon) {
			log.Printf("issue verification token: %v", issueErr)
		}
		if issueErr == nil {
			if sendErr := h.mailer.Send(r.Context(), u.Email, "Confirme seu email no Symphonia", "Confirme seu email abrindo este link (valido por 24 horas):\n"+h.publicURL+"/verify-email?token="+url.QueryEscape(token)); sendErr != nil {
				log.Printf("send verification email: %v", sendErr)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "if the address is pending verification, an email was sent"})
}

func (h *Handler) VerifyEmail(w http.ResponseWriter, r *http.Request) {
	var req actionTokenRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	userID, err := h.store.VerifyEmail(r.Context(), req.Token)
	if err != nil {
		h.actionError(w, "verify email", err)
		return
	}
	u, err := h.users.FindByID(r.Context(), userID)
	if err != nil {
		h.internalError(w, "find verified user", err)
		return
	}
	h.respondWithSession(w, r, u, http.StatusOK)
}

func (h *Handler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	if !h.deliveryConfigured() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "email delivery is unavailable"})
		return
	}
	var req emailRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !user.ValidateEmail(strings.TrimSpace(req.Email)) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid email format"})
		return
	}
	u, err := h.users.FindByEmail(r.Context(), req.Email)
	if err != nil && !errors.Is(err, user.ErrUserNotFound) {
		h.internalError(w, "find account", err)
		return
	}
	if err == nil && u.EmailVerifiedAt != nil {
		token, issueErr := h.store.Issue(r.Context(), u.ID, "reset_password", 30*time.Minute, time.Minute)
		if issueErr != nil && !errors.Is(issueErr, ErrTooSoon) {
			log.Printf("issue reset token: %v", issueErr)
		}
		if issueErr == nil {
			if sendErr := h.mailer.Send(r.Context(), u.Email, "Redefina sua senha no Symphonia", "Redefina sua senha abrindo este link (valido por 30 minutos):\n"+h.publicURL+"/reset-password?token="+url.QueryEscape(token)); sendErr != nil {
				log.Printf("send reset email: %v", sendErr)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "if the address has an account, an email was sent"})
}

func (h *Handler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var req resetPasswordRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := h.store.ResetPassword(r.Context(), req.Token, req.NewPassword); err != nil {
		h.actionError(w, "reset password", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "password changed"})
}

func (h *Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	var req changePasswordRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	userID, _ := UserIDFromContext(r.Context())
	version, err := h.store.ChangePassword(r.Context(), userID, req.CurrentPassword, req.NewPassword)
	if err != nil {
		h.actionError(w, "change password", err)
		return
	}
	token, err := GenerateTokenVersion(userID, version)
	if err != nil {
		h.internalError(w, "issue session", err)
		return
	}
	w.Header().Set("Authorization", "Bearer "+token)
	writeJSON(w, http.StatusOK, map[string]string{"message": "password changed"})
}

func (h *Handler) respondWithSession(w http.ResponseWriter, r *http.Request, u *user.User, status int) {
	session, err := h.store.CreateSession(r.Context(), u.ID, u.AuthVersion, r.UserAgent())
	if err != nil {
		h.internalError(w, "issue session", err)
		return
	}
	w.Header().Set("Authorization", "Bearer "+session.AccessToken)
	w.Header().Set("X-Refresh-Token", session.RefreshToken)
	writeJSON(w, status, sanitizeUser(u))
}

func (h *Handler) internalError(w http.ResponseWriter, operation string, err error) {
	log.Printf("%s: %v", operation, err)
	status := http.StatusInternalServerError
	message := "internal server error"
	if errors.Is(err, ErrMailUnavailable) {
		status = http.StatusServiceUnavailable
		message = "email delivery is unavailable"
	}
	writeJSON(w, status, map[string]string{"error": message})
}

func (h *Handler) deliveryConfigured() bool {
	if h.publicURL == "" || h.mailer == nil {
		return false
	}
	origin, err := url.Parse(h.publicURL)
	if err != nil || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || (origin.Scheme != "https" && !(origin.Scheme == "http" && (origin.Hostname() == "localhost" || origin.Hostname() == "127.0.0.1"))) {
		return false
	}
	if smtpMailer, ok := h.mailer.(*SMTPMailer); ok {
		return smtpMailer.Host != "" && smtpMailer.From != ""
	}
	return true
}

func (h *Handler) actionError(w http.ResponseWriter, operation string, err error) {
	switch {
	case errors.Is(err, ErrInvalidActionToken):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid or expired link"})
	case errors.Is(err, user.ErrPasswordTooWeak):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "password must be 8 to 72 bytes"})
	case errors.Is(err, ErrWrongPassword):
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "current password is incorrect"})
	case errors.Is(err, user.ErrPasswordMissing):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "account has no password"})
	default:
		h.internalError(w, operation, err)
	}
}

func (h *Handler) Session(w http.ResponseWriter, r *http.Request) {
	uid, ok := UserIDFromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	u, err := h.users.FindByID(r.Context(), uid)
	if err != nil {
		if errors.Is(err, user.ErrUserNotFound) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "user not found"})
			return
		}
		log.Printf("session error: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
		return
	}

	writeJSON(w, http.StatusOK, sanitizeUser(u))
}

func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) { var req refreshRequest; if !decodeJSON(w, r, &req) { return }; session, err := h.store.RefreshSession(r.Context(), req.RefreshToken, r.UserAgent()); if err != nil { writeJSON(w, http.StatusUnauthorized, map[string]string{"error":"invalid or expired refresh token"}); return }; w.Header().Set("Authorization", "Bearer "+session.AccessToken); w.Header().Set("X-Refresh-Token", session.RefreshToken); writeJSON(w, http.StatusOK, map[string]string{"message":"session refreshed"}) }

func (h *Handler) LogoutOtherSessions(w http.ResponseWriter, r *http.Request) { uid, _ := UserIDFromContext(r.Context()); sid, ok := SessionIDFromContext(r.Context()); if !ok { writeJSON(w, http.StatusConflict, map[string]string{"error":"session does not support device management"}); return }; if err := h.store.RevokeOtherSessions(r.Context(), uid, sid); err != nil { h.internalError(w, "revoke sessions", err); return }; writeJSON(w, http.StatusOK, map[string]string{"message":"other sessions revoked"}) }

func (h *Handler) Reauthenticate(w http.ResponseWriter, r *http.Request) { var req reauthenticateRequest; if !decodeJSON(w, r, &req) { return }; uid, _ := UserIDFromContext(r.Context()); sid, ok := SessionIDFromContext(r.Context()); if !ok { writeJSON(w, http.StatusConflict, map[string]string{"error":"session does not support reauthentication"}); return }; if err := h.store.Reauthenticate(r.Context(), uid, sid, req.Password); err != nil { h.actionError(w, "reauthenticate", err); return }; writeJSON(w, http.StatusOK, map[string]string{"message":"identity confirmed"}) }

func (h *Handler) DeleteAccount(w http.ResponseWriter, r *http.Request) { var req deleteAccountRequest; if !decodeJSON(w, r, &req) { return }; if req.Confirmation != "EXCLUIR MINHA CONTA" { writeJSON(w, http.StatusBadRequest, map[string]string{"error":"type EXCLUIR MINHA CONTA to confirm"}); return }; uid, _ := UserIDFromContext(r.Context()); sid, ok := SessionIDFromContext(r.Context()); if !ok { writeJSON(w, http.StatusConflict, map[string]string{"error":"session does not support account deletion"}); return }; if err := RevokeConfiguredApple(r.Context()); err != nil { h.internalError(w, "revoke Apple identity", err); return }; old, err := h.store.DeleteAccount(r.Context(), uid, sid); if err != nil { if err.Error() == "recent reauthentication required" { writeJSON(w, http.StatusUnauthorized, map[string]string{"error":"recent reauthentication required"}); return }; h.internalError(w, "delete account", err); return }; if path := h.users.ProfilePhotoPath(old); path != "" { _ = os.Remove(path) }; w.WriteHeader(http.StatusNoContent) }


type profileRequest struct {
	Name  string `json:"name"`
	Bio   string `json:"bio"`
	Phone string `json:"phone"`
}

func (h *Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	var req profileRequest
	if !decodeJSON(w, r, &req) { return }
	id, _ := UserIDFromContext(r.Context())
	u, err := h.users.UpdateProfile(r.Context(), id, req.Name, req.Bio, req.Phone)
	if err != nil {
		if errors.Is(err, user.ErrUserNotFound) || err.Error() == "invalid profile" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid profile"})
			return
		}
		h.internalError(w, "update profile", err)
		return
	}
	writeJSON(w, http.StatusOK, sanitizeUser(u))
}

const maxProfilePhotoSize = 5 << 20

func (h *Handler) UploadProfilePhoto(w http.ResponseWriter, r *http.Request) {
	id, _ := UserIDFromContext(r.Context()); r.Body = http.MaxBytesReader(w, r.Body, maxProfilePhotoSize+1<<20)
	if err := r.ParseMultipartForm(maxProfilePhotoSize + 1<<20); err != nil { writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error":"profile photo is too large"}); return }
	file, _, err := r.FormFile("photo"); if err != nil { writeJSON(w, http.StatusBadRequest, map[string]string{"error":"profile photo is required"}); return }; defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxProfilePhotoSize+1)); if err != nil || len(data) > maxProfilePhotoSize { writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error":"profile photo must be at most 5 MB"}); return }
	ext := map[string]string{"image/jpeg":"jpg", "image/png":"png", "image/webp":"webp"}[http.DetectContentType(data)]; if ext == "" { writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error":"profile photo must be JPEG, PNG or WebP"}); return }
	dir := os.Getenv("PROFILE_PHOTO_DIR"); if dir == "" { dir = "data/profile-photos" }; if err := os.MkdirAll(dir, 0o750); err != nil { h.internalError(w, "create photo directory", err); return }
	random := make([]byte, 12); if _, err := rand.Read(random); err != nil { h.internalError(w, "create photo key", err); return }; key := fmt.Sprintf("%d-%x.%s", id, random, ext)
	tmp, err := os.CreateTemp(dir, ".upload-*"); if err != nil { h.internalError(w, "create photo", err); return }; tmpName := tmp.Name(); defer os.Remove(tmpName)
	if _, err = tmp.Write(data); err == nil { err = tmp.Close() } else { _ = tmp.Close() }; if err == nil { err = os.Rename(tmpName, filepath.Join(dir, key)) }; if err != nil { h.internalError(w, "save photo", err); return }
	old, err := h.users.ReplaceProfilePhoto(r.Context(), id, key); if err != nil { _ = os.Remove(filepath.Join(dir, key)); h.internalError(w, "save profile photo", err); return }; if oldPath := h.users.ProfilePhotoPath(old); oldPath != "" { _ = os.Remove(oldPath) }
	u, err := h.users.FindByID(r.Context(), id); if err != nil { h.internalError(w, "find profile", err); return }; writeJSON(w, http.StatusOK, sanitizeUser(u))
}

func (h *Handler) RemoveProfilePhoto(w http.ResponseWriter, r *http.Request) {
	id, _ := UserIDFromContext(r.Context()); old, err := h.users.ReplaceProfilePhoto(r.Context(), id, ""); if err != nil { h.internalError(w, "remove profile photo", err); return }; if path := h.users.ProfilePhotoPath(old); path != "" { _ = os.Remove(path) }
	u, err := h.users.FindByID(r.Context(), id); if err != nil { h.internalError(w, "find profile", err); return }; writeJSON(w, http.StatusOK, sanitizeUser(u))
}

func (h *Handler) ProfilePhoto(w http.ResponseWriter, r *http.Request) {
	id, _ := UserIDFromContext(r.Context()); key, err := h.users.ProfilePhoto(r.Context(), id); if err != nil { http.NotFound(w, r); return }; path := h.users.ProfilePhotoPath(key); if path == "" { http.NotFound(w, r); return }; http.ServeFile(w, r, path)
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(data); err != nil {
		log.Printf("write json response: %v", err)
	}
}
