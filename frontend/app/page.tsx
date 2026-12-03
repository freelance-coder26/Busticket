"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { apiRequest, getSession, setSession } from "../services/api.js";
import { BusIcon, Field, ReportIcon, WalletIcon } from "../features/admin/admin-ui";

type LoginResult = {
  utilisateur: { id: string; nom: string; login: string; role: string; transporteurId: string | null; doitChangerMotDePasse: boolean };
  accessToken: string;
};

// Après connexion, chaque rôle retrouve directement son espace : le receveur l'application
// hors ligne, les autres l'administration web. Le superadmin n'est volontairement pas accepté
// ici : il dispose de sa propre page (/plateforme). Un mot de passe encore temporaire (voir
// backend/src/routes/auth.js) passe toujours avant cette redirection : le serveur bloque de toute
// façon toute autre route tant qu'il n'est pas changé (voir middleware/authenticate.js).
function redirectAfterLogin(utilisateur: LoginResult["utilisateur"], router: ReturnType<typeof useRouter>) {
  if (utilisateur.doitChangerMotDePasse) router.push("/changer-mot-de-passe");
  else if (utilisateur.role === "RECEVEUR") router.push("/receveur");
  else router.push("/dashboard");
}

const FEATURES = [
  { Icon: WalletIcon, label: "Recettes et tickets du jour" },
  { Icon: BusIcon, label: "Bus, chauffeurs et receveurs" },
  { Icon: ReportIcon, label: "Rapports journaliers fiables" },
];

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12c1.8-4 5.6-7 10-7s8.2 3 10 7c-1.8 4-5.6 7-10 7s-8.2-3-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a2.5 2.5 0 0 0 3.5 3.5" />
      <path d="M6.3 6.6C4 8.2 2.4 10.2 2 12c.9 2.9 4.9 7.3 10 7.3 1.8 0 3.4-.5 4.8-1.3M12 4.7c5.1 0 9.1 4.4 10 7.3-.3 1-.9 2.1-1.8 3.2" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  // L'app receveur (Capacitor) partage cet écran avec le web (décision retenue : pas d'écran séparé),
  // mais reste connectée par défaut (voir décisions §2/§4) : pas de case « Rester connecté » à décocher,
  // et le dépannage renvoie vers le transporteur plutôt que vers l'administrateur Magbana.
  const isNativeApp = Capacitor.isNativePlatform();
  const [login, setLogin] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = getSession() as LoginResult | null;
      if (saved && saved.utilisateur.role !== "ADMIN_PLATEFORME") {
        redirectAfterLogin(saved.utilisateur, router);
        return;
      }
      setCheckingSession(false);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      // espace: "standard" fait refuser un compte plateforme par le serveur avant même qu'un jeton ne
      // soit émis (voir backend/src/routes/auth.js) — ce n'est plus seulement un choix d'affichage ici.
      // Même formulaire pour le transporteur/gestionnaire et pour le receveur : un seul point d'entrée.
      const session = await apiRequest<LoginResult>("/auth/login", {
        method: "POST",
        body: { login, motDePasse, espace: "standard", remember: isNativeApp ? true : remember },
      });
      setSession(session, isNativeApp ? true : remember);
      redirectAfterLogin(session.utilisateur, router);
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "Impossible de joindre le serveur. Vérifiez que le backend est démarré.");
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) return <main className="loading-screen">Chargement…</main>;

  return (
    <div className="login-screen">
      <aside className="login-aside">
        <div className="login-brand">
          <img src="/magbana-mark.svg" alt="" className="login-brand-mark" />
          <span>Magbana</span>
        </div>

        <div className="login-aside-content">
          <h1>Suivez vos recettes, vos bus et votre équipe.</h1>
          <p>La billetterie électronique des bus urbains de Conakry.</p>
          <ul className="login-features">
            {FEATURES.map(({ Icon, label }) => (
              <li key={label} className="login-feature">
                <span className="login-feature-icon"><Icon size={18} /></span>
                {label}
              </li>
            ))}
          </ul>
        </div>

        <p className="login-aside-footer">Magbana · une solution Gorohitech</p>
        <div className="login-aside-decor" aria-hidden="true" />
      </aside>

      <main className="login-main">
        <div className="login-main-body">
          <div className="login-form-wrap">
            <h1>Connexion</h1>
            <p className="muted">Espace transporteur et administration</p>

            {error && (
              <div className="alert alert-error" role="alert">
                {error}
                <button className="alert-close" onClick={() => setError("")} aria-label="Fermer">×</button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="form-stack">
              <Field
                label={isNativeApp ? "Identifiant" : "Identifiant ou e-mail"}
                required
                autoComplete="username"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder={isNativeApp ? "Fourni par votre transporteur" : "Ex. transporteur@gmail.com"}
              />

              <label className="field">
                <span>Mot de passe</span>
                <div className="password-input">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={motDePasse}
                    onChange={(e) => setMotDePasse(e.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
              </label>

              <div className="login-options">
                {isNativeApp ? (
                  <span />
                ) : (
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                    />
                    <span className="switch-track" aria-hidden="true" />
                    <span className="switch-text">Rester connecté</span>
                  </label>
                )}
                <button type="button" className="text-link" onClick={() => setShowForgotHelp((value) => !value)}>
                  Mot de passe oublié ?
                </button>
              </div>

              {showForgotHelp && (
                <p className="login-help-note">
                  {isNativeApp
                    ? "Contactez votre transporteur : lui seul peut réinitialiser votre mot de passe."
                    : "Seul l’administrateur Magbana peut réinitialiser votre mot de passe : contactez-le."}
                </p>
              )}

              <button className="button button-primary" type="submit" disabled={loading}>
                {loading ? "Connexion…" : "Se connecter"}
              </button>
            </form>

            {!isNativeApp && (
              <>
                <p className="login-footnote">
                  Pas encore d’accès ? Votre accès est créé par l’administrateur Magbana.
                </p>

                <div className="login-receiver-note">
                  <span className="login-receiver-icon"><BusIcon size={18} /></span>
                  <div>
                    <strong>Vous êtes receveur ?</strong>
                    <p>Connectez-vous ici avec les identifiants fournis par votre transporteur.</p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <p className="login-main-footer">Aide · Confidentialité</p>
      </main>
    </div>
  );
}
