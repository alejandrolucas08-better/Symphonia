import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Avatar, initialsFor } from "../components/ui/Avatar";
import { AppHeader } from "../components/layout/AppHeader";
import { PhotoCropDialog } from "../components/account/PhotoCropDialog";
import { useAuth } from "../hooks/useAuth";
import { useProfilePhoto } from "../hooks/useProfilePhoto";
import { api, userFacingError } from "../services/api";

export function ChangePassword() {
  const { user, token, replaceToken, updateUser, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const photoPreview = useProfilePhoto(token, user?.profile_photo_key);
  const [photoPending, setPhotoPending] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [profilePending, setProfilePending] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [linkPending, setLinkPending] = useState(false);
  const [linkError, setLinkError] = useState("");
  const googleError = new URLSearchParams(location.search).get("google_error");

  useEffect(() => {
    api.providers().then(({ data }) => setGoogleAvailable(data.google)).catch(() => setGoogleAvailable(false));
  }, []);

  async function savePhoto(cropped: File) {
    if (!token) return;
    setPhotoPending(true);
    setPhotoError("");
    try {
      const { data } = await api.uploadProfilePhoto(token, cropped);
      updateUser(data);
      setPhoto(null);
    } catch (err) {
      setPhotoError(userFacingError(err));
    } finally {
      setPhotoPending(false);
    }
  }

  return <>
    <AppHeader />
    <main id="main-content" className="container account-page">
      <header className="account-intro">
        <p className="eyebrow">SUA CONTA</p>
        <h1>Seu perfil</h1>
        <p className="muted">Cuide das suas informações e de como você aparece nas conversas.</p>
      </header>

      <section className="account-section" aria-labelledby="profile-title">
        <div className="account-section-heading">
          <h2 id="profile-title">Dados pessoais</h2>
          <p className="muted">Nome, foto e informações de contato.</p>
        </div>
        <div className="account-photo-row">
          {photoPreview ? <img className="account-photo" src={photoPreview} alt="Sua foto de perfil" /> : <Avatar initials={initialsFor(user?.name ?? "Usuário")} />}
          <div className="account-photo-actions">
            <p className="account-photo-label">Foto de perfil</p>
            <p className="muted">JPEG, PNG ou WebP · até 5 MB</p>
            <div className="account-inline-actions">
              <input
                ref={fileInput}
                className="sr-only"
                aria-label="Selecionar foto de perfil"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                    setPhotoError("Escolha uma imagem JPEG, PNG ou WebP.");
                    return;
                  }
                  if (file.size > 5 * 1024 * 1024) {
                    setPhotoError("A foto deve ter no máximo 5 MB.");
                    return;
                  }
                  setPhotoError("");
                  setPhoto(file);
                }}
              />
              <button className="account-text-button" type="button" disabled={photoPending} onClick={() => fileInput.current?.click()}>
                {user?.profile_photo_key ? "Trocar foto" : "Escolher foto"}
              </button>
              {user?.profile_photo_key && <button className="account-text-button account-text-button-muted" type="button" disabled={photoPending} onClick={async () => {
                if (!token) return;
                setPhotoPending(true);
                setPhotoError("");
                try {
                  updateUser((await api.removeProfilePhoto(token)).data);
                } catch (err) {
                  setPhotoError(userFacingError(err));
                } finally {
                  setPhotoPending(false);
                }
              }}>Remover foto</button>}
            </div>
            {photoError && <p className="error-message" role="alert">{photoError}</p>}
          </div>
        </div>

        <form className="account-form" onSubmit={async (event) => {
          event.preventDefault();
          if (!token) return;
          const data = new FormData(event.currentTarget);
          setProfileError("");
          setProfileSuccess(false);
          setProfilePending(true);
          try {
            const result = await api.updateProfile(token, {
              name: String(data.get("name") ?? ""),
              bio: String(data.get("bio") ?? ""),
              phone: String(data.get("phone") ?? ""),
            });
            updateUser(result.data);
            setProfileSuccess(true);
          } catch (err) {
            setProfileError(userFacingError(err));
          } finally {
            setProfilePending(false);
          }
        }}>
          <div className="field"><label htmlFor="profile-name">nome</label><input id="profile-name" name="name" defaultValue={user?.name} maxLength={60} autoComplete="name" required /></div>
          <div className="field"><label htmlFor="profile-bio">bio</label><textarea id="profile-bio" name="bio" defaultValue={user?.bio} maxLength={500} rows={3} /></div>
          <div className="field"><label htmlFor="profile-phone">telefone</label><input id="profile-phone" name="phone" type="tel" defaultValue={user?.phone} maxLength={30} autoComplete="tel" /></div>
          {profileError && <p className="error-message" role="alert">{profileError}</p>}
          {profileSuccess && <p className="account-feedback" role="status">Perfil atualizado com sucesso.</p>}
          <button className="action-link form-submit" type="submit" disabled={profilePending}>{profilePending ? "salvando..." : "Salvar perfil"}</button>
        </form>
      </section>

      <section className="account-section" aria-labelledby="access-title">
        <div className="account-section-heading">
          <h2 id="access-title">Acesso à conta</h2>
          <p className="muted">Seu e-mail e formas de entrar no Symphonia.</p>
        </div>
        <p className="account-email">{user?.email}</p>
        {googleError && <p className="error-message" role="alert">{googleError === "google_email_mismatch" ? "Use no Google o mesmo e-mail desta conta." : "Não foi possível vincular esta conta ao Google."}</p>}
        {user?.google_linked ? <p className="account-provider-status">Google vinculado</p> : googleAvailable && <button className="oauth-button account-link-google" type="button" disabled={linkPending} onClick={async () => {
          if (!token) return;
          setLinkPending(true);
          setLinkError("");
          try {
            const { data } = await api.startGoogleLink(token);
            window.location.assign(data.url);
          } catch (err) {
            setLinkError(userFacingError(err));
            setLinkPending(false);
          }
        }}>{linkPending ? "Conectando..." : "Vincular Google"}</button>}
        {linkError && <p className="error-message" role="alert">{linkError}</p>}

        <div className="account-password">
          <h3>Alterar senha</h3>
          {!user?.has_password ? <p className="muted">Esta conta não tem senha. <Link to="/forgot-password">Defina uma senha por e-mail</Link>.</p> : (
            <form className="account-form" onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              setPasswordError("");
              setPasswordSuccess(false);
              if (data.get("new_password") !== data.get("confirmation")) {
                setPasswordError("As senhas precisam ser iguais.");
                return;
              }
              if (!token) return;
              setPasswordPending(true);
              try {
                const result = await api.changePassword(token, String(data.get("current_password") ?? ""), String(data.get("new_password") ?? ""));
                if (!result.token) throw new Error("missing session token");
                replaceToken(result.token);
                form.reset();
                setPasswordSuccess(true);
              } catch (err) {
                setPasswordError(userFacingError(err));
              } finally {
                setPasswordPending(false);
              }
            }}>
              <div className="field"><label htmlFor="current-password">senha atual</label><input id="current-password" name="current_password" type="password" autoComplete="current-password" required /></div>
              <div className="field"><label htmlFor="account-new-password">nova senha</label><input id="account-new-password" name="new_password" type="password" autoComplete="new-password" minLength={8} required /></div>
              <div className="field"><label htmlFor="account-confirm-password">confirmar nova senha</label><input id="account-confirm-password" name="confirmation" type="password" autoComplete="new-password" minLength={8} required /></div>
              {passwordError && <p className="error-message" role="alert">{passwordError}</p>}
              {passwordSuccess && <p className="account-feedback" role="status">Senha alterada com sucesso.</p>}
              <button className="action-link form-submit" type="submit" disabled={passwordPending}>{passwordPending ? "salvando..." : "Salvar senha"}</button>
            </form>
          )}
        </div>
      </section>

      <section className="account-section account-danger" aria-labelledby="delete-title">
        <div className="account-section-heading">
          <h2 id="delete-title">Excluir conta</h2>
          <p className="muted">Essa ação anonimiza seus dados e não pode ser desfeita.</p>
        </div>
        <form className="account-form" onSubmit={async (event) => {
          event.preventDefault();
          if (!token) return;
          const data = new FormData(event.currentTarget);
          setDeleteError("");
          setDeletePending(true);
          try {
            await api.reauthenticate(token, String(data.get("delete_password") ?? ""));
            await api.deleteAccount(token, String(data.get("confirmation") ?? ""));
            logout();
            navigate("/", { replace: true });
          } catch (err) {
            setDeleteError(userFacingError(err));
          } finally {
            setDeletePending(false);
          }
        }}>
          <div className="field"><label htmlFor="delete-password">senha para excluir</label><input id="delete-password" name="delete_password" type="password" autoComplete="current-password" required /></div>
          <div className="field"><label htmlFor="delete-confirmation">digite EXCLUIR MINHA CONTA</label><input id="delete-confirmation" name="confirmation" required /></div>
          {deleteError && <p className="error-message" role="alert">{deleteError}</p>}
          <button className="button account-delete-button" type="submit" disabled={deletePending}>{deletePending ? "excluindo..." : "Excluir minha conta"}</button>
        </form>
      </section>
    </main>
    {photo && <PhotoCropDialog file={photo} saving={photoPending} error={photoError} onCancel={() => setPhoto(null)} onSave={savePhoto} />}
  </>;
}
