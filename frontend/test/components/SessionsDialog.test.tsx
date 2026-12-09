// Couvre le panneau « Sessions actives » (features/admin/SessionsDialog.tsx), accessible depuis le
// profil dans AdminApp : liste des connexions actives, distinction de la session courante, et
// révocation d'une session précise.
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

type SessionActiveFixture = {
  id: string;
  agentUtilisateur: string | null;
  adresseIp: string | null;
  createdAt: string;
  expireAt: string;
  remember: boolean;
  estSessionActuelle: boolean;
};

function sessionsFixture(): SessionActiveFixture[] {
  return [
    {
      id: "session-courante",
      agentUtilisateur: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0",
      adresseIp: "41.1.2.3",
      createdAt: "2026-12-08T10:00:00.000Z",
      expireAt: "2027-01-07T10:00:00.000Z",
      remember: true,
      estSessionActuelle: true,
    },
    {
      id: "session-autre-appareil",
      agentUtilisateur: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/118.0 Safari/537.36",
      adresseIp: "41.1.2.4",
      createdAt: "2026-12-07T09:00:00.000Z",
      expireAt: "2027-01-06T09:00:00.000Z",
      remember: true,
      estSessionActuelle: false,
    },
  ];
}

// Mocke directement "../../features/admin/admin.api" (plutôt que services/api.js, un niveau plus bas) :
// admin.api.ts fait un import STATIQUE de services/api.js, donc une fois réellement évalué une 1re fois
// dans ce process, son binding interne vers apiRequest reste figé sur le mock alors actif, même si
// services/api.js est re-mocké ensuite (voir AdminFeaturePages.test.tsx, downloadAuditExport, pour le
// même constat). Mocker admin.api lui-même évite que son vrai code ne soit jamais exécuté.
// t.mock.module remplace la totalité des exports du module mocké : les autres fonctions de admin.api,
// non utilisées par SessionsDialog, sont donc fournies mais jamais censées être appelées ici.
async function monterDialogue(t: import("node:test").TestContext, {
  listSessions,
  revokeSession,
}: {
  listSessions: () => Promise<SessionActiveFixture[]>;
  revokeSession: (id: string) => Promise<unknown>;
}) {
  function nonMocke(nom: string) {
    return async () => { throw new Error(`${nom} non mocké dans ce test.`); };
  }
  t.mock.module("../../features/admin/admin.api", {
    namedExports: {
      logout: nonMocke("logout"),
      listSessions,
      revokeSession,
      runAdminAction: nonMocke("runAdminAction"),
      downloadSalesExport: nonMocke("downloadSalesExport"),
      downloadAuditExport: nonMocke("downloadAuditExport"),
      getSaleDetail: nonMocke("getSaleDetail"),
      getRapportDetail: nonMocke("getRapportDetail"),
      loadAdminPage: nonMocke("loadAdminPage"),
    },
  });
  // Cache-busting : sans lui, un test qui importe le composant une 2e fois récupère le module déjà
  // chargé (et son import statique de "./admin.api" déjà résolu) par un test précédent.
  const { SessionsDialog } = await import(`../../features/admin/SessionsDialog.tsx?t=${Date.now()}-${Math.random()}`);
  render(<SessionsDialog onClose={() => {}} />);
}

test("affiche les sessions actives et distingue la session courante", async (t) => {
  try {
    await monterDialogue(t, {
      listSessions: async () => sessionsFixture(),
      revokeSession: async () => { throw new Error("revokeSession non attendu dans ce test."); },
    });

    await waitFor(() => assert.ok(screen.getByText(/Application Android — cette session/)));
    assert.ok(screen.getByText("Navigateur Chrome"));
    assert.ok(screen.getByText(/41\.1\.2\.3/));
    assert.ok(screen.getByText(/41\.1\.2\.4/));
    // Seule la session non courante porte un bouton de révocation (la session courante se ferme via
    // le bouton « Se déconnecter » habituel, voir SessionsDialog.tsx).
    assert.equal(screen.getAllByText("Déconnecter").length, 1);
  } finally {
    cleanup();
  }
});

test("affiche un message quand aucune session n'est active", async (t) => {
  try {
    await monterDialogue(t, {
      listSessions: async () => [],
      revokeSession: async () => { throw new Error("revokeSession non attendu dans ce test."); },
    });
    await waitFor(() => assert.ok(screen.getByText("Aucune session active.")));
  } finally {
    cleanup();
  }
});

test("révoquer une session l'enlève de la liste après rechargement", async (t) => {
  try {
    let revoked = false;
    await monterDialogue(t, {
      listSessions: async () => (revoked
        ? sessionsFixture().filter((item) => item.id !== "session-autre-appareil")
        : sessionsFixture()),
      revokeSession: async (id) => {
        assert.equal(id, "session-autre-appareil");
        revoked = true;
      },
    });

    await waitFor(() => assert.ok(screen.getByText("Déconnecter")));
    fireEvent.click(screen.getByText("Déconnecter"));

    await waitFor(() => assert.equal(screen.queryByText("Déconnecter"), null));
    assert.ok(screen.getByText(/Application Android — cette session/), "la session courante reste affichée");
  } finally {
    cleanup();
  }
});

test("affiche un message d'erreur quand le chargement échoue", async (t) => {
  try {
    await monterDialogue(t, {
      listSessions: async () => { throw new Error("Session expirée."); },
      revokeSession: async () => { throw new Error("revokeSession non attendu dans ce test."); },
    });
    await waitFor(() => assert.ok(screen.getByText("Session expirée.")));
  } finally {
    cleanup();
  }
});
