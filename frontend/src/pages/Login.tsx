import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthLayout } from "../components/layout/AuthLayout";
import { GoogleSignIn } from "../components/auth/GoogleSignIn";
import { AppleSignIn } from "../components/auth/AppleSignIn";
import { useAuth } from "../hooks/useAuth";
import { userFacingError } from "../services/api";
import { safeReturnTo } from "../utils/navigation";

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const returnTo = safeReturnTo(location.state);

  const oauthError = new URLSearchParams(location.search).get("error");

  return (
    <AuthLayout title="entre na sua" emphasis="CONTA.">
      <p className="eyebrow form-kicker">BOM TER VOCÊ POR AQUI.</p>
      {oauthError && <p className="error-message" role="alert">{oauthError === "google_email_exists" ? "Este e-mail já tem uma conta. Entre com sua senha e vincule o Google em Conta." : "Não foi possível entrar com Google. Tente novamente."}</p>}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          setSubmitting(true);
          try {
            const data = new FormData(event.currentTarget);
            await login({
              email: String(data.get("email") ?? ""),
              password: String(data.get("password") ?? ""),
            });
            navigate(returnTo, { replace: true });
          } catch (err) {
            setError(userFacingError(err));
          } finally {
            setSubmitting(false);
          }
        }}
        onChange={() => setError("")}
      >
        <div className="field">
          <label htmlFor="email">email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="voce@email.com"
            required
            maxLength={254}
          />
        </div>
        <div className="field">
          <label htmlFor="password">senha</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Sua senha"
            required
          />
        </div>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <button
          className="action-link form-submit"
          type="submit"
          disabled={submitting}
        >
          {submitting ? "entrando..." : "Entrar"}{" "}
          <span className="action-arrow">
            <ArrowUpRight size={22} />
          </span>
        </button>
      </form>
      <div className="auth-help-links">
        <Link to="/forgot-password">Esqueceu a senha?</Link>
        <Link to="/resend-verification">Reenviar confirmação</Link>
      </div>
      <GoogleSignIn returnTo={returnTo} />
      <AppleSignIn />
      <p className="auth-switch">
        ainda não possui conta?
        <br />
        <Link to="/register" state={{ returnTo }}>
          criar conta <ArrowUpRight size={15} />
        </Link>
      </p>
    </AuthLayout>
  );
}
