"use client";

import { useEffect } from "react";
import Navbar from "../components/Navbar";

// Filet de secours client pour toute erreur de rendu non gérée par une page (voir app/not-found.tsx
// pour les routes introuvables). Le message détaillé reste dans la console, jamais affiché tel quel :
// une erreur de rendu n'est pas une erreur API déjà traduite (voir shared/admin-utils.js, translateApiError).
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="login-screen">
      <Navbar />
      <div className="login-screen-body">
        <div className="login-decoration" />
        <div className="login-card">
          <h1>Une erreur est survenue</h1>
          <p className="muted">
            L’application a rencontré un problème inattendu. Réessayez, ou revenez à l’accueil si ça persiste.
          </p>
          <button className="button button-primary" onClick={reset}>Réessayer</button>
        </div>
      </div>
    </div>
  );
}
