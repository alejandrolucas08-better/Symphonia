import { useEffect, useState } from "react";
import { api, userFacingError } from "../../services/api";
import { useAuth } from "../../hooks/useAuth";

declare global {
  interface Window {
    AppleID?: { auth: { init(options: Record<string, unknown>): void; signIn(): Promise<{ authorization: { id_token: string }; user?: { name?: { firstName?: string; lastName?: string } } }> } };
  }
}

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function AppleSignIn() {
  const { completeSession } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [clientID, setClientID] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.providers().then(({ data }) => {
      if (!data.apple || !data.apple_client_id) return;
      setClientID(data.apple_client_id);
      const script = document.createElement("script");
      script.src = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
      script.onload = () => setEnabled(!!window.AppleID);
      document.head.appendChild(script);
    }).catch(() => setEnabled(false));
  }, []);

  if (!enabled) return null;
  return <div className="oauth-choice">
    <span>ou</span>
    {error && <p className="error-message" role="alert">{error}</p>}
    <button type="button" className="oauth-button" disabled={pending} onClick={async () => {
      setPending(true);
      setError("");
      try {
        const nonce = randomNonce();
        window.AppleID?.auth.init({ clientId: clientID, scope: "name email", usePopup: true, nonce, redirectURI: window.location.origin });
        const result = await window.AppleID?.auth.signIn();
        if (!result) throw new Error("Apple sign-in did not return a credential");
        const name = [result.user?.name?.firstName, result.user?.name?.lastName].filter(Boolean).join(" ");
        const { data, token } = await api.loginApple(result.authorization.id_token, nonce, name);
        if (!token) throw new Error("missing session token");
        completeSession(data, token);
        window.location.assign("/home");
      } catch (err) {
        setError(userFacingError(err));
      } finally {
        setPending(false);
      }
    }}>{pending ? "entrando..." : "Continuar com Apple"}</button>
  </div>;
}
