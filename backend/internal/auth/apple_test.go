package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAppleIdentityTokenValidation(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	encoded := func(value any) string {
		contents, marshalErr := json.Marshal(value)
		if marshalErr != nil {
			t.Fatal(marshalErr)
		}
		return base64.RawURLEncoding.EncodeToString(contents)
	}
	keys := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{map[string]string{
			"kid": "apple-test-key", "kty": "RSA", "alg": "RS256",
			"n": base64.RawURLEncoding.EncodeToString(key.PublicKey.N.Bytes()),
			"e": base64.RawURLEncoding.EncodeToString([]byte{1, 0, 1}),
		}}})
	}))
	defer keys.Close()

	apple := &AppleOAuth{clientID: "com.example.web", client: keys.Client(), jwksURL: keys.URL}
	identity := appleIdentity{Issuer: appleIssuer, Audience: apple.clientID, Subject: "apple-subject", Email: "relay@example.com", Nonce: "nonce-1", Expires: time.Now().Add(time.Hour).Unix()}
	sign := func(value appleIdentity) string {
		unsigned := encoded(map[string]string{"alg": "RS256", "kid": "apple-test-key"}) + "." + encoded(value)
		digest := sha256.Sum256([]byte(unsigned))
		signature, signErr := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
		if signErr != nil {
			t.Fatal(signErr)
		}
		return unsigned + "." + base64.RawURLEncoding.EncodeToString(signature)
	}
	if got, err := apple.verifyIdentityToken(context.Background(), sign(identity), "nonce-1"); err != nil || got.Subject != identity.Subject {
		t.Fatalf("valid token: %+v, %v", got, err)
	}
	for name, change := range map[string]func(*appleIdentity){
		"wrong audience": func(value *appleIdentity) { value.Audience = "other" },
		"wrong issuer":   func(value *appleIdentity) { value.Issuer = "https://example.com" },
		"wrong nonce":    func(value *appleIdentity) { value.Nonce = "other" },
		"expired":        func(value *appleIdentity) { value.Expires = time.Now().Add(-time.Minute).Unix() },
	} {
		t.Run(name, func(t *testing.T) {
			changed := identity
			change(&changed)
			if _, err := apple.verifyIdentityToken(context.Background(), sign(changed), "nonce-1"); err == nil {
				t.Fatal("accepted invalid Apple identity")
			}
		})
	}
}
