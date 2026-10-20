package auth

import "net/http"

func WriteProviders(w http.ResponseWriter, google, apple bool, appleClientID string) {
	writeJSON(w, http.StatusOK, map[string]any{
		"google":          google,
		"apple":           apple,
		"apple_client_id": appleClientID,
	})
}
