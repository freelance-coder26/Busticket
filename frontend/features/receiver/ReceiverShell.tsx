"use client";

// Shell dédié au receveur : sidebar + topbar, volontairement séparé du shell de l'espace
// transporteur/gestionnaire (AdminApp.tsx) pour ne jamais se marcher dessus avec ce côté-là de
// l'application. Sur téléphone, la sidebar devient un tiroir ouvert par un bouton hamburger dans la
// topbar (voir globals.css, media query 760px), pour laisser toute la hauteur d'écran à la vente.
import { useState, type ReactNode } from "react";

export type ReceiverPage = "vente" | "historique" | "journees";

const NAV_ITEMS: Array<{ id: ReceiverPage; label: string }> = [
  { id: "vente", label: "Vente" },
  { id: "historique", label: "Historique" },
  { id: "journees", label: "Journées" },
];

const PAGE_TITLES: Record<ReceiverPage, string> = {
  vente: "Vente",
  historique: "Historique du trajet",
  journees: "Journées",
};

function MenuIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function CloseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function BusIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="4" y="9" width="40" height="23" rx="6" fill="var(--gold)" stroke="#0b1a33" strokeWidth="2.5" />
      <rect x="8.5" y="14" width="8.5" height="8.5" rx="2" fill="#eaf2ff" />
      <rect x="19.75" y="14" width="8.5" height="8.5" rx="2" fill="#eaf2ff" />
      <rect x="31" y="14" width="8.5" height="8.5" rx="2" fill="#eaf2ff" />
      <rect x="4" y="27" width="40" height="4" fill="#0b1a33" />
      <circle cx="14" cy="37" r="4.3" fill="#0b1a33" />
      <circle cx="14" cy="37" r="1.6" fill="var(--gold)" />
      <circle cx="34" cy="37" r="4.3" fill="#0b1a33" />
      <circle cx="34" cy="37" r="1.6" fill="var(--gold)" />
    </svg>
  );
}

export default function ReceiverShell({
  page, onNavigate, busCode, receveurLogin, online, syncing, unsyncedCount, onSync, onSignOut, children,
}: {
  page: ReceiverPage;
  onNavigate: (page: ReceiverPage) => void;
  busCode?: string;
  receveurLogin: string;
  online: boolean;
  syncing: boolean;
  unsyncedCount: number;
  onSync: () => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  // Tiroir fermé par défaut, y compris sur grand écran où il n'a aucun effet (la sidebar y reste
  // toujours visible : voir globals.css, .receiver-shell-sidebar hors media query 760px).
  const [menuOpen, setMenuOpen] = useState(false);

  const statusLabel = syncing
    ? "Synchronisation…"
    : online
      ? (unsyncedCount > 0 ? `En ligne · ${unsyncedCount} à synchroniser` : "En ligne")
      : (unsyncedCount > 0 ? `Hors ligne · ${unsyncedCount} à synchroniser` : "Hors ligne");

  function navigateTo(nextPage: ReceiverPage) {
    onNavigate(nextPage);
    setMenuOpen(false);
  }

  return (
    <div className="receiver-shell">
      <aside className={menuOpen ? "receiver-shell-sidebar is-open" : "receiver-shell-sidebar"}>
        <div className="receiver-shell-sidebar-head">
          <div>
            <div className="receiver-shell-brand"><BusIcon /><span className="receiver-shell-brand-name">Magbana</span></div>
            <p className="receiver-shell-brand-sub">{busCode ? `Bus ${busCode} · ` : ""}Receveur {receveurLogin}</p>
          </div>
          <button className="receiver-shell-close" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu">
            <CloseIcon />
          </button>
        </div>
        <nav className="receiver-shell-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              className={item.id === page ? "receiver-shell-nav-item active" : "receiver-shell-nav-item"}
              onClick={() => navigateTo(item.id)}
            >
              {item.label}
              {item.id === "historique" && unsyncedCount > 0 && <span className="dot-badge">{unsyncedCount}</span>}
            </button>
          ))}
        </nav>
        <div className="receiver-shell-bottom">
          <button
            className={online ? "receiver-shell-status is-online" : "receiver-shell-status"}
            onClick={onSync}
            disabled={!online || syncing}
          >
            <span className="dot" aria-hidden="true" />
            {statusLabel}
          </button>
          <button className="receiver-shell-signout" onClick={onSignOut}>Se déconnecter</button>
        </div>
      </aside>
      {menuOpen && (
        <button className="receiver-shell-backdrop" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu" />
      )}
      <div className="receiver-shell-main">
        <header className="receiver-shell-topbar">
          <button
            className="receiver-shell-hamburger"
            onClick={() => setMenuOpen(true)}
            aria-label="Ouvrir le menu"
            aria-expanded={menuOpen}
          >
            <MenuIcon />
          </button>
          <h1>{PAGE_TITLES[page]}</h1>
        </header>
        <main className="receiver-shell-content">{children}</main>
      </div>
    </div>
  );
}
