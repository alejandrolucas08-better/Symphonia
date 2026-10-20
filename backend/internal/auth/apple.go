package auth

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/institucional/symphonia/backend/internal/user"
)

const appleIssuer = "https://appleid.apple.com"

type AppleOAuth struct {
	store   *Store
	client  *http.Client
	jwksURL string
	clientID string
}

func RevokeConfiguredApple(ctx context.Context) error {
	token, clientID, secret := strings.TrimSpace(os.Getenv("APPLE_REVOCATION_TOKEN")), strings.TrimSpace(os.Getenv("APPLE_CLIENT_ID")), strings.TrimSpace(os.Getenv("APPLE_CLIENT_SECRET"))
	if token == "" && clientID == "" && secret == "" { return nil }
	if token == "" || clientID == "" || secret == "" { return errors.New("Apple revocation configuration is incomplete") }
	form := url.Values{"client_id": {clientID}, "client_secret": {secret}, "token": {token}, "token_type_hint": {"refresh_token"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://appleid.apple.com/auth/revoke", strings.NewReader(form.Encode())); if err != nil { return err }
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded"); res, err := (&http.Client{Timeout: 10*time.Second}).Do(req); if err != nil { return err }; defer res.Body.Close()
	if res.StatusCode != http.StatusOK { return fmt.Errorf("Apple revoke HTTP %d", res.StatusCode) }; return nil
}


func NewAppleOAuth(store *Store) *AppleOAuth {
	return &AppleOAuth{
		store: store,
		client: &http.Client{Timeout: 10 * time.Second},
		jwksURL: "https://appleid.apple.com/auth/keys",
		clientID: strings.TrimSpace(os.Getenv("APPLE_CLIENT_ID")),
	}
}

func (a *AppleOAuth) Enabled() bool { return a.clientID != "" }

type appleLoginRequest struct {
	IdentityToken string `json:"identity_token"`
	Nonce         string `json:"nonce"`
	Name          string `json:"name"`
}

type appleIdentity struct {
	Issuer   string `json:"iss"`
	Audience string `json:"aud"`
	Subject  string `json:"sub"`
	Email    string `json:"email"`
	Nonce    string `json:"nonce"`
	Expires  int64  `json:"exp"`
}

func (a *AppleOAuth) Providers(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"apple": a.Enabled(), "apple_client_id": a.clientID})
}

func (a *AppleOAuth) Login(w http.ResponseWriter, r *http.Request) {
	if !a.Enabled() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "Apple sign-in is unavailable"})
		return
	}
	var req appleLoginRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.IdentityToken == "" || req.Nonce == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Apple identity token and nonce are required"})
		return
	}
	identity, err := a.verifyIdentityToken(r.Context(), req.IdentityToken, req.Nonce)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid Apple identity token"})
		return
	}
	u, err := a.store.AppleUser(r.Context(), identity.Subject, identity.Email, req.Name)
	if err != nil {
		log.Printf("Apple account login failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
		return
	}
	if identity.Email == "" && u.Email == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Apple account email is unavailable"})
		return
	}
	// Apple identities are verified by Apple, including private relay addresses.
	u.EmailVerifiedAt = &u.CreatedAt
	session, err := a.store.CreateSession(r.Context(), u.ID, u.AuthVersion, r.UserAgent())
	if err != nil {
		log.Printf("generate Apple session: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to generate token"})
		return
	}
	w.Header().Set("Authorization", "Bearer "+session.AccessToken)
	w.Header().Set("X-Refresh-Token", session.RefreshToken)
	writeJSON(w, http.StatusOK, sanitizeUser(u))
}

func (a *AppleOAuth) verifyIdentityToken(ctx context.Context, raw, nonce string) (appleIdentity, error) {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return appleIdentity{}, ErrInvalidToken
	}
	var header struct {
		Algorithm string `json:"alg"`
		KeyID     string `json:"kid"`
	}
	head, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(head, &header) != nil || header.Algorithm != "RS256" || header.KeyID == "" {
		return appleIdentity{}, ErrInvalidToken
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, a.jwksURL, nil)
	if err != nil {
		return appleIdentity{}, err
	}
	response, err := a.client.Do(request)
	if err != nil {
		return appleIdentity{}, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return appleIdentity{}, fmt.Errorf("Apple JWKS HTTP %d", response.StatusCode)
	}
	var keys struct{ Keys []jwk `json:"keys"` }
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&keys); err != nil {
		return appleIdentity{}, err
	}
	var publicKey *rsa.PublicKey
	for _, key := range keys.Keys {
		if key.KeyID != header.KeyID || key.Type != "RSA" || (key.Algorithm != "" && key.Algorithm != "RS256") {
			continue
		}
		n, nErr := base64.RawURLEncoding.DecodeString(key.N)
		e, eErr := base64.RawURLEncoding.DecodeString(key.E)
		if nErr != nil || eErr != nil || len(e) == 0 || len(e) > 4 {
			return appleIdentity{}, ErrInvalidToken
		}
		exponent := 0
		for _, b := range e {
			exponent = exponent*256 + int(b)
		}
		if exponent < 3 {
			return appleIdentity{}, ErrInvalidToken
		}
		publicKey = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: exponent}
		break
	}
	if publicKey == nil {
		return appleIdentity{}, ErrInvalidToken
	}
	signature, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return appleIdentity{}, ErrInvalidToken
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if rsa.VerifyPKCS1v15(publicKey, crypto.SHA256, digest[:], signature) != nil {
		return appleIdentity{}, ErrInvalidToken
	}
	claims, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return appleIdentity{}, ErrInvalidToken
	}
	var identity appleIdentity
	if json.Unmarshal(claims, &identity) != nil || identity.Issuer != appleIssuer || identity.Audience != a.clientID || identity.Subject == "" || identity.Nonce != nonce || identity.Expires <= time.Now().Unix() {
		return appleIdentity{}, ErrInvalidToken
	}
	if identity.Email != "" && !user.ValidateEmail(identity.Email) {
		return appleIdentity{}, errors.New("invalid Apple email")
	}
	return identity, nil
}
