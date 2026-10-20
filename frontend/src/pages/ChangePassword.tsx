import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AppHeader } from "../components/layout/AppHeader";
import { useAuth } from "../hooks/useAuth";
import { api, userFacingError } from "../services/api";

export function ChangePassword() {
  const { user, token, replaceToken, updateUser } = useAuth();
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [profilePending, setProfilePending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [linkPending, setLinkPending] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [photoPending, setPhotoPending] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const googleError = new URLSearchParams(location.search).get("google_error");

  useEffect(() => {
    api.providers().then(({ data }) => setGoogleAvailable(data.google)).catch(() => setGoogleAvailable(false));
  }, []);
  return <>
    <AppHeader />
    <main id="main-content" className="container account-page">
      <p className="eyebrow">SUA CONTA</p>
      <h1>Alterar senha</h1>
      <p className="muted">{user?.email}</p>
      <section aria-labelledby="photo-title"><h2 id="photo-title">Foto de perfil</h2><p className="muted">JPEG, PNG ou WebP, até 5 MB.</p><input aria-label="Foto de perfil" type="file" accept="image/jpeg,image/png,image/webp" disabled={photoPending} onChange={async (event) => { const photo = event.target.files?.[0]; if (!photo || !token) return; setPhotoPending(true); setPhotoError(""); try { updateUser((await api.uploadProfilePhoto(token, photo)).data); } catch (err) { setPhotoError(userFacingError(err)); } finally { setPhotoPending(false); event.target.value = ""; } }} />{user?.profile_photo_key && <button type="button" className="action-link" disabled={photoPending} onClick={async () => { if (!token) return; setPhotoPending(true); try { updateUser((await api.removeProfilePhoto(token)).data); } catch (err) { setPhotoError(userFacingError(err)); } finally { setPhotoPending(false); } }}>Remover foto</button>}{photoError && <p className="error-message" role="alert">{photoError}</p>}</section>
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (!token || !user) return;
        const data = new FormData(event.currentTarget);
        setProfileError(""); setProfileSuccess(false); setProfilePending(true);
        try {
          const result = await api.updateProfile(token, { name: String(data.get("name") ?? ""), bio: String(data.get("bio") ?? ""), phone: String(data.get("phone") ?? "") });
          updateUser(result.data); setProfileSuccess(true);
        } catch (err) { setProfileError(userFacingError(err)); }
        finally { setProfilePending(false); }
      }}>
        <div className="field"><label htmlFor="profile-name">nome</label><input id="profile-name" name="name" defaultValue={user?.name} maxLength={60} required /></div>
        <div className="field"><label htmlFor="profile-bio">bio</label><textarea id="profile-bio" name="bio" defaultValue={user?.bio} maxLength={500} /></div>
        <div className="field"><label htmlFor="profile-phone">telefone</label><input id="profile-phone" name="phone" type="tel" defaultValue={user?.phone} maxLength={30} /></div>
        {profileError && <p className="error-message" role="alert">{profileError}</p>}
        {profileSuccess && <p role="status">Perfil atualizado com sucesso.</p>}
        <button className="action-link form-submit" type="submit" disabled={profilePending}>{profilePending ? "salvando..." : "Salvar perfil"}</button>
      </form>
      {googleError && <p className="error-message" role="alert">{googleError === "google_email_mismatch" ? "Use no Google o mesmo e-mail desta conta." : "Não foi possível vincular esta conta ao Google."}</p>}
      {user?.google_linked ? <p className="account-provider-status">Google vinculado</p> : googleAvailable && <button className="oauth-button account-link-google" type="button" disabled={linkPending} onClick={async () => {
        if (!token) return;
        setLinkPending(true); setLinkError("");
        try {
          const { data } = await api.startGoogleLink(token);
          window.location.assign(data.url);
        } catch (err) {
          setLinkError(userFacingError(err)); setLinkPending(false);
        }
      }}>{linkPending ? "Conectando..." : "Vincular Google"}</button>}
      {linkError && <p className="error-message" role="alert">{linkError}</p>}
      <section aria-labelledby="security-title"><h2 id="security-title">Segurança da conta</h2><button type="button" className="action-link" onClick={async () => { if (!token) return; try { await api.revokeOtherSessions(token); setSuccess(true); } catch (err) { setError(userFacingError(err)); } }}>Sair de outros dispositivos</button><h2>Excluir conta</h2><p className="muted">Essa ação anonimiza seus dados conforme a LGPD e não pode ser desfeita.</p><form onSubmit={async (event) => { event.preventDefault(); if (!token) return; const data = new FormData(event.currentTarget); setError(""); setPending(true); try { await api.reauthenticate(token, String(data.get("delete_password") ?? "")); await api.deleteAccount(token, String(data.get("confirmation") ?? "")); navigate("/"); } catch (err) { setError(userFacingError(err)); } finally { setPending(false); } }}><div className="field"><label htmlFor="delete-password">senha atual</label><input id="delete-password" name="delete_password" type="password" required /></div><div className="field"><label htmlFor="delete-confirmation">digite EXCLUIR MINHA CONTA</label><input id="delete-confirmation" name="confirmation" required /></div><button className="action-link form-submit" type="submit" disabled={pending}>{pending ? "excluindo..." : "Excluir minha conta"}</button></form></section>
      {!user?.has_password ? <p>Esta conta usa o Google. <Link to="/forgot-password">Defina uma senha por e-mail</Link>.</p> : (
        <form onSubmit={async (event) => {
          event.preventDefault(); setError(""); setSuccess(false);
          const form = event.currentTarget;
          const data = new FormData(form);
          if (data.get("new_password") !== data.get("confirmation")) { setError("As senhas precisam ser iguais."); return; }
          if (!token) return;
          setPending(true);
          try {
            const result = await api.changePassword(token, String(data.get("current_password") ?? ""), String(data.get("new_password") ?? ""));
            if (!result.token) throw new Error("missing session token");
            replaceToken(result.token);
            form.reset(); setSuccess(true);
          } catch (err) { setError(userFacingError(err)); }
          finally { setPending(false); }
        }}>
          <div className="field"><label htmlFor="current-password">senha atual</label><input id="current-password" name="current_password" type="password" autoComplete="current-password" required /></div>
          <div className="field"><label htmlFor="account-new-password">nova senha</label><input id="account-new-password" name="new_password" type="password" autoComplete="new-password" minLength={8} required /></div>
          <div className="field"><label htmlFor="account-confirm-password">confirmar nova senha</label><input id="account-confirm-password" name="confirmation" type="password" autoComplete="new-password" minLength={8} required /></div>
          {error && <p className="error-message" role="alert">{error}</p>}
          {success && <p role="status">Senha alterada com sucesso.</p>}
          <button className="action-link form-submit" type="submit" disabled={pending}>{pending ? "salvando..." : "Salvar senha"}</button>
        </form>
      )}
    </main>
  </>;
}
