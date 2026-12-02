"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, getSession, setSession } from "../services/api.js";
import Navbar from "../components/Navbar";
import { Field } from "../features/admin/admin-ui";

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

export default function LoginPage() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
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
      const session = await apiRequest<LoginResult>("/auth/login", {
        method: "POST",
        body: { login, motDePasse, espace: "standard" },
      });
      setSession(session);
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
      <Navbar />
      <div className="login-screen-body">
        <div className="login-decoration" />
        <div className="login-card">
          <h1>Magbana</h1>
          <p className="muted">Votre espace de gestion. Connectez-vous pour suivre vos bus, vos ventes et vos recettes.</p>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
              <button className="alert-close" onClick={() => setError("")} aria-label="Fermer">×</button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="form-stack">
            <Field
              label="Identifiant"
              required
              autoComplete="username"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder="ex: transporteur1"
            />
            <Field
              label="Mot de passe"
              type="password"
              required
              autoComplete="current-password"
              value={motDePasse}
              onChange={(e) => setMotDePasse(e.target.value)}
            />
            <button className="button button-primary" type="submit" disabled={loading}>
              {loading ? "Connexion…" : "Se connecter"}
            </button>
          </form>

          <p className="login-footnote">
            La sécurité des accès est vérifiée par le serveur.
          </p>
        </div>
      </div>
    </div>
  );
}
