"use client";

// Centralise le motif répété à l'identique dans app/page.tsx, app/plateforme/page.tsx et
// app/changer-mot-de-passe/page.tsx : lire la session après le montage (setTimeout(0), pour que la
// lecture de window.localStorage ne tourne jamais pendant le rendu serveur/l'hydratation), puis soit
// rediriger, soit laisser la page s'afficher. Un futur changement de ce flux (délai, lecture de
// session) ne se répercute plus que dans ce seul fichier. AdminApp.tsx a son propre motif, plus riche
// (il initialise aussi la page/l'onglet depuis l'URL) : volontairement laissé à part plutôt que forcé
// dans cette même forme générique.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { restoreSession } from "../services/api.js";

export function useSessionGate<Session>(
  onSession: (session: Session | null, router: ReturnType<typeof useRouter>) => void | "handled",
): boolean {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const saved = await restoreSession() as Session | null;
      if (cancelled) return;
      const outcome = onSession(saved, router);
      if (outcome !== "handled") setCheckingSession(false);
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return checkingSession;
}
