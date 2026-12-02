"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiRequest, getSession, setSession } from "../../services/api.js";
import Navbar from "../../components/Navbar";
import { Field } from "../../features/admin/admin-ui";

type LoginResult = {
  utilisateur: { id: string; nom: string; login: string; role: string; transporteurId: string | null };
  accessToken: string;
};

// Page de connexion dédiée à l'administrateur plateforme (Magbana), séparée du login partagé
// des transporteurs/gestionnaires/contrôleurs/receveurs pour garder cet accès à part.
export default function PlatformLoginPage() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = getSession() as LoginResult | null;
      if (saved && saved.utilisateur.role === "ADMIN_PLATEFORME") {
        router.push("/dashboard");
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
      // espace: "plateforme" fait refuser un compte non plateforme par le serveur avant même qu'un
      // jeton ne soit émis (voir backend/src/routes/auth.js) — ce n'est plus seulement un choix
      // d'affichage ici.
      const session = await apiRequest<LoginResult>("/auth/login", {
        method: "POST",
        body: { login, motDePasse, espace: "plateforme" },
      });
      setSession(session);
      router.push("/dashboard");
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
          <h1>Espace plateforme</h1>
          <p className="muted">Réservé aux administrateurs Magbana. Gère les transporteurs et leur compte principal.</p>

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
              placeholder="ex: superadmin"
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
            Vous n&apos;êtes pas administrateur plateforme ? <Link href="/">Connexion transporteur/receveur</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
