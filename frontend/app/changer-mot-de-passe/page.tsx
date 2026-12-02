"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest, clearSession, getSession, setSession } from "../../services/api.js";
import Navbar from "../../components/Navbar";
import { Field } from "../../features/admin/admin-ui";

type Session = {
  utilisateur: { id: string; nom: string; login: string; role: string; transporteurId: string | null; doitChangerMotDePasse: boolean };
  accessToken: string;
};

function redirectToSpace(role: string, router: ReturnType<typeof useRouter>) {
  if (role === "RECEVEUR") router.push("/receveur");
  else router.push("/dashboard");
}

// Page dédiée au changement de mot de passe obligatoire après la création d'un compte (transporteur,
// gestionnaire, receveur, contrôleur) ou après sa réinitialisation par un tiers (voir
// backend/src/routes/auth.js et backend/src/routes/utilisateurs.js). Le serveur bloque de toute façon
// toute autre route tant que ce n'est pas réglé (voir middleware/authenticate.js) : cette page n'est
// donc pas une simple formalité d'interface, c'est le seul moyen de retrouver l'accès au compte.
export default function ChangerMotDePassePage() {
  const router = useRouter();
  const [motDePasseActuel, setMotDePasseActuel] = useState("");
  const [nouveauMotDePasse, setNouveauMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = getSession() as Session | null;
      if (!saved) {
        router.push("/");
        return;
      }
      if (!saved.utilisateur.doitChangerMotDePasse) {
        // Rien à faire ici : évite qu'un compte déjà à jour reste coincé sur cette page via un
        // lien direct ou le bouton "précédent" du navigateur.
        redirectToSpace(saved.utilisateur.role, router);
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

    if (nouveauMotDePasse.length < 8) {
      setError("Le nouveau mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (nouveauMotDePasse !== confirmation) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }

    setLoading(true);
    try {
      const result = await apiRequest<{ utilisateur: Session["utilisateur"] }>("/auth/changer-mot-de-passe", {
        method: "POST",
        body: { motDePasseActuel, nouveauMotDePasse },
      });
      const current = getSession() as Session;
      setSession({ utilisateur: result.utilisateur, accessToken: current.accessToken });
      redirectToSpace(result.utilisateur.role, router);
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "Impossible de joindre le serveur. Vérifiez que le backend est démarré.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch {
      // La déconnexion locale doit réussir même si l'appel serveur échoue (hors ligne, jeton expiré…).
    } finally {
      clearSession();
      router.push("/");
    }
  }

  if (checkingSession) return <main className="loading-screen">Chargement…</main>;

  return (
    <div className="login-screen">
      <Navbar />
      <div className="login-screen-body">
        <div className="login-decoration" />
        <div className="login-card">
          <h1>Changer le mot de passe</h1>
          <p className="muted">
            Ce mot de passe a été défini par quelqu’un d’autre. Choisissez-en un nouveau avant de continuer.
          </p>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
              <button className="alert-close" onClick={() => setError("")} aria-label="Fermer">×</button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="form-stack">
            <Field
              label="Mot de passe actuel"
              type="password"
              required
              autoComplete="current-password"
              value={motDePasseActuel}
              onChange={(e) => setMotDePasseActuel(e.target.value)}
            />
            <Field
              label="Nouveau mot de passe (8 caractères minimum)"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={nouveauMotDePasse}
              onChange={(e) => setNouveauMotDePasse(e.target.value)}
            />
            <Field
              label="Confirmer le nouveau mot de passe"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
            <button className="button button-primary" type="submit" disabled={loading}>
              {loading ? "Changement…" : "Changer le mot de passe"}
            </button>
          </form>

          <p className="login-footnote">
            Mauvais compte ? <button type="button" className="text-button" onClick={handleLogout}>Se déconnecter</button>
          </p>
        </div>
      </div>
    </div>
  );
}
