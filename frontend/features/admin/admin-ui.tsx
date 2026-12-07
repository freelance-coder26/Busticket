import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Nœud de la topbar (AdminApp) où PageHeading porte son titre et son bouton d'action (voir plus bas) :
// une seule bande d'en-tête pour toute l'app, jamais un en-tête par page qui défile avec son contenu
// (section 6 du cahier des charges Équipe/Dashboard, demandé pour toutes les pages, pas seulement
// Équipe/Dashboard). groupLabel = libellé du groupe de menu courant (ex. "Équipe", "Réseau" : voir
// shared/admin-utils.js, ADMIN_GROUPS), affiché en petit au-dessus du titre, comme sur la maquette.
// `slot: null` par défaut : un appel de PageHeading hors d'AdminApp (tests isolés) retombe sur un
// rendu normal, inline.
export const TopbarSlotContext = createContext<{ slot: HTMLDivElement | null; groupLabel: string | null }>({ slot: null, groupLabel: null });

type IconProps = { size?: number };

// Icônes vectorielles (héritent de la couleur via currentColor) : évite de dépendre
// du rendu de glyphes Unicode décoratifs (▰ ◷ ▤ ₣ ↔ ↗), inconstant selon la police/l'OS,
// notamment dans la WebView Android qui embarque l'app receveur.
export function BusIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="12" rx="2" />
      <path d="M3 13h18" />
      <circle cx="7.5" cy="19" r="1.5" />
      <circle cx="16.5" cy="19" r="1.5" />
    </svg>
  );
}

export function ClockIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

export function TicketIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4Z" />
      <path d="M14 6v12" strokeDasharray="2 2.5" />
    </svg>
  );
}

export function WalletIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <circle cx="16" cy="14.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SwapIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h13l-3-3" />
      <path d="M20 16H7l3 3" />
    </svg>
  );
}

// Icônes ajoutées pour la nouvelle identité visuelle de l'espace transporteur (section 6 du cahier des
// charges Équipe/Dashboard) : même grille 24, même trait 2 px arrondi que les icônes ci-dessus.
export function DashboardIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="8" height="10" rx="1.5" />
      <rect x="13" y="3" width="8" height="6" rx="1.5" />
      <rect x="13" y="11" width="8" height="10" rx="1.5" />
      <rect x="3" y="15" width="8" height="6" rx="1.5" />
    </svg>
  );
}

// Deux personnes : symbolise la page « Équipe » (chauffeurs + receveurs), dans le même style que les
// autres icônes du jeu (voir docs/magbana-icones-planche.png, non fourni telle quelle dans ce dépôt).
export function TeamIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8.5" cy="7.5" r="3" />
      <path d="M2.5 20v-1.5a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5V20" />
      <circle cx="17" cy="8.5" r="2.3" />
      <path d="M15.5 10.3A4.3 4.3 0 0 1 21.5 14v1.3" />
    </svg>
  );
}

export function RouteIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="5.5" cy="6" r="2" />
      <circle cx="18.5" cy="18" r="2" />
      <path d="M5.5 8v3a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4" strokeDasharray="2.5 2.5" />
    </svg>
  );
}

export function ReportIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6Z" />
      <path d="M15 3v4h4" />
      <path d="M9 13h6M9 17h6M9 9h2" />
    </svg>
  );
}

export function PlusIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function SearchIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.3-4.3" />
    </svg>
  );
}

export function MoreIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

// Appareil de vente (préfixe de ticket) : une tablette, pour distinguer la page « Appareils » du reste
// de la sidebar une fois celle-ci à plat (plus de regroupement « Plus », voir AdminApp.tsx).
export function DeviceIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

// Journal d'audit : une liste à cocher, pour la distinguer des autres pages de type « rapport ».
export function AuditIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4h10v16H5V8Z" />
      <path d="M9 4v4H5" />
      <path d="m8.5 12.5 1.3 1.3L12.5 11" />
    </svg>
  );
}

export function LogoutIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 8l-4 4 4 4" />
      <path d="M14 12H3" />
    </svg>
  );
}

export function Button({
  children,
  variant = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "quiet" | "danger" }) {
  return <button className={`button button-${variant}`} {...props}>{children}</button>;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>;
}

export function Empty({ children = "Aucun élément pour le moment." }: { children?: ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

export function Table({ children }: { children: ReactNode }) {
  return <div className="table-scroll"><table>{children}</table></div>;
}

export function Field({
  label,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}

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

// Même rôle que Field, avec un bouton œil pour afficher/masquer la saisie : partagé plutôt que
// dupliqué, pour que toute page qui saisit un mot de passe (connexion, changement obligatoire...)
// en bénéficie de la même façon — une faute de frappe y est plus coûteuse qu'ailleurs.
export function PasswordField({
  label,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="field">
      <span>{label}</span>
      <div className="password-input">
        <input {...props} type={visible ? "text" : "password"} />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </label>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select {...props}>{children}</select>
    </label>
  );
}

// Titre de page + bouton d'action : porté dans la topbar partagée par toute l'app (une seule bande
// d'en-tête, jamais un en-tête par page qui défile avec son contenu), via le contexte ci-dessus. Sans
// topbar disponible (tests isolés d'une page), reste un rendu inline classique avec eyebrow/description.
export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  const { slot, groupLabel } = useContext(TopbarSlotContext);
  if (slot) {
    return createPortal(
      <div className="page-heading page-heading-topbar">
        <div className="page-heading-topbar-titles">
          {groupLabel && <p className="topbar-breadcrumb">{groupLabel}</p>}
          <h1>{title}</h1>
        </div>
        {action}
      </div>,
      slot,
    );
  }
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="muted">{description}</p></div><div className="page-heading-right">{action}</div></div>;
}

export function PanelTitle({ title, count }: { title: string; count: number }) {
  return <div className="panel-title"><h2>{title}</h2><span className="count-pill">{count}</span></div>;
}

let formDialogIdSeed = 0;

// Formulaire d'ajout/modification en fenêtre modale : le format commun à toute l'app (section 6, étendu
// depuis la page Équipe à chaque formulaire d'ajout — Bus, Lignes, Appareils, Services, Transporteurs…)
// pour qu'aucun ne reste affiché en permanence dans le contenu. `wide` élargit la boîte pour un
// formulaire à deux colonnes (ex. Lignes + simulateur de prix).
export function FormDialog({ title, onClose, wide = false, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  // Identifiant stable pour la durée de vie du composant (un seul appel par montage), sans dépendre
  // d'un id React externe à fournir à chaque site d'appel.
  const [titleId] = useState(() => `form-dialog-title-${++formDialogIdSeed}`);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className={`detail-dialog ${wide ? "detail-dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="panel-title">
          <h2 id={titleId}>{title}</h2>
          <button className="alert-close" type="button" onClick={onClose} aria-label="Fermer">×</button>
        </div>
        {children}
      </section>
    </div>
  );
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

// Raccourcis de période : évite de ressaisir les dates à chaque contrôle quotidien.
export function DatePresets({ onSelect }: { onSelect: (from: string, to: string) => void }) {
  const now = new Date();
  const todayIso = isoDate(now);
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return (
    <div className="form-actions">
      <button type="button" className="text-button" onClick={() => onSelect(todayIso, todayIso)}>Aujourd’hui</button>
      <button type="button" className="text-button" onClick={() => onSelect(isoDate(weekAgo), todayIso)}>7 jours</button>
      <button type="button" className="text-button" onClick={() => onSelect(isoDate(monthStart), todayIso)}>Ce mois</button>
    </div>
  );
}

// Pagination générique pour une liste dont la taille de page est fixe (pas de filtres propres à
// faire persister) : bus, lignes, utilisateurs, appareils. Ventes et Journées ont leurs propres
// contrôles car ils rechargent aussi leurs filtres de date/bus/receveur en même temps.
export function Pagination({ page, total, pageSize, loading, onChange }: {
  page: number; total: number; pageSize: number; loading: boolean; onChange: (page: number) => void;
}) {
  if (total <= pageSize) return null;
  const lastPage = Math.ceil(total / pageSize);
  return (
    <div className="pagination">
      <Button variant="quiet" disabled={page <= 1 || loading} onClick={() => onChange(page - 1)}>← Précédent</Button>
      <span>Page {page} sur {lastPage}</span>
      <Button variant="quiet" disabled={page >= lastPage || loading} onClick={() => onChange(page + 1)}>Suivant →</Button>
    </div>
  );
}

export function Status({ active }: { active: boolean }) {
  return <span className={`status ${active ? "status-active" : "status-inactive"}`}>{active ? "Actif" : "Inactif"}</span>;
}

export type RowMenuAction = { label: string; onClick: () => void; danger?: boolean } | null;

// Menu « ⋯ » en bout de ligne de tableau, rendu en portail pour rester visible au-dessus du tableau.
export function RowMenu({ actions, label = "Actions" }: { actions: RowMenuAction[]; label?: string }) {
  const visible = actions.filter((action): action is Exclude<RowMenuAction, null> => action !== null);
  const [menu, setMenu] = useState<{ x: number; y: number; anchorTop: number } | null>(null);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  function ouvrir(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (menu) {
      setMenu(null);
      return;
    }
    if (!anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    setMenu({ x: rect.left, y: rect.bottom + 6, anchorTop: rect.top });
  }

  useLayoutEffect(() => {
    if (!menu || !popoverRef.current) return;

    const rect = popoverRef.current.getBoundingClientRect();
    const margin = 8;
    const x = Math.max(margin, Math.min(menu.x, window.innerWidth - rect.width - margin));
    let y = menu.y;
    if (y + rect.height > window.innerHeight - margin) {
      y = menu.anchorTop - rect.height - 6;
    }
    y = Math.max(margin, y);

    if (x !== menu.x || y !== menu.y) setMenu({ ...menu, x, y });
  }, [menu]);

  const isOpen = menu !== null;

  useEffect(() => {
    if (!isOpen) return;

    function fermerSiExterieur(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!anchorRef.current?.contains(target) && !popoverRef.current?.contains(target)) setMenu(null);
    }
    function fermerAvecEchap(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(null);
    }

    document.addEventListener("pointerdown", fermerSiExterieur);
    document.addEventListener("keydown", fermerAvecEchap);
    return () => {
      document.removeEventListener("pointerdown", fermerSiExterieur);
      document.removeEventListener("keydown", fermerAvecEchap);
    };
  }, [isOpen]);

  return (
    <div className="row-menu-wrapper">
      <button
        ref={anchorRef}
        type="button"
        className="row-menu-button"
        aria-label={label}
        aria-expanded={isOpen}
        onClick={ouvrir}
      >
        <MoreIcon size={16} />
      </button>
      {isOpen && menu && createPortal(
        <div ref={popoverRef} className="row-menu-popover" role="menu" style={{ left: menu.x, top: menu.y }}>
          {visible.map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              className={`row-menu-item ${action.danger ? "row-menu-item-danger" : ""}`}
              onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenu(null); action.onClick(); }}
            >
              {action.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
export type ConfirmRequest = { message: string; onConfirm: () => void };
// password : mot de passe généré par le serveur à afficher une seule fois (création de compte ou
// réinitialisation). Séparé du message pour que la boîte de dialogue puisse le présenter groupé par
// blocs de 5 caractères, avec un bouton Copier, plutôt que noyé dans une phrase (section 3 du cahier
// des charges). La valeur réelle transmise à l'API reste la chaîne brute, sans tiret.
export type InfoRequest = { message: string; password?: string };
export type PromptRequest = {
  message: string;
  onSubmit: (value: string) => void;
  inputType?: "text" | "password";
};

const FOCUSABLE_SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Piège le focus dans la boîte de dialogue tant qu'elle est montée, ferme sur Échap,
// et rend le focus à l'élément précédemment actif à la fermeture.
export function useDialogFocusTrap<T extends HTMLElement>(onClose: () => void, options?: { closeOnEscape?: boolean }) {
  const containerRef = useRef<T | null>(null);
  const closeOnEscape = options?.closeOnEscape ?? true;
  // onClose est presque toujours une fonction recréée à chaque rendu de l'appelant (ex.
  // onClose={() => { setShow(false); ... }}) : si l'effet ci-dessous en dépendait, il se relançait à
  // chaque frappe dans un champ du formulaire (puisque taper fait re-rendre le parent), et sa première
  // ligne vole alors le focus pour le remettre sur le premier champ — précisément le bug « le focus
  // sort du champ à chaque lettre tapée ». Des refs gardent toujours la dernière valeur sans jamais
  // relancer l'effet, qui ne doit s'exécuter qu'au montage/démontage de la boîte de dialogue.
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  // Écrit après le rendu (jamais pendant), comme l'exige React : un ref n'est pas une valeur de rendu.
  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;
  }, [onClose, closeOnEscape]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const getFocusable = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((element) => !element.hasAttribute("disabled"));

    const previouslyFocused = document.activeElement as HTMLElement | null;
    (getFocusable()[0] ?? container).focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (closeOnEscapeRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = getFocusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    container.addEventListener("keydown", handleKeyDown);
    return () => {
      container.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
    // Montage/démontage uniquement (voir le commentaire plus haut sur onCloseRef/closeOnEscapeRef).
  }, []);

  return containerRef;
}

// Remplace window.confirm par une boîte de dialogue accessible et stylée, cohérente avec le reste de l'interface.
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  if (!request) return null;
  return <ConfirmDialogBody request={request} onClose={onClose} />;
}

function ConfirmDialogBody({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
        <p id="confirm-dialog-title">{request.message}</p>
        <div className="form-actions">
          <Button variant="quiet" type="button" onClick={onClose}>Annuler</Button>
          <Button type="button" onClick={() => { const { onConfirm } = request; onClose(); onConfirm(); }}>Confirmer</Button>
        </div>
      </section>
    </div>
  );
}

// Annonce une information que l'utilisateur doit acquitter (ex. un mot de passe généré, affiché une
// seule fois) : un seul bouton, pas de distinction annuler/confirmer puisqu'il n'y a rien à décider.
export function InfoDialog({ request, onClose }: { request: InfoRequest | null; onClose: () => void }) {
  if (!request) return null;
  return <InfoDialogBody request={request} onClose={onClose} />;
}

// Groupement purement visuel (ex. « KR7M-4TPX ») : la valeur copiée ou transmise à l'API reste la
// chaîne brute, sans tiret — seul l'affichage est scindé en blocs de 5 caractères pour être plus
// facile à lire ou dicter à l'oral.
function groupePourAffichage(valeur: string): string {
  return valeur.match(/.{1,5}/g)?.join("-") ?? valeur;
}

function InfoDialogBody({ request, onClose }: { request: InfoRequest; onClose: () => void }) {
  // Un mot de passe généré n'est jamais réaffiché par le serveur : contrairement aux autres boîtes de
  // dialogue, ni Échap ni un clic en dehors ne doivent pouvoir la fermer par accident, seul le bouton l'autorise.
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose, { closeOnEscape: !request.password });
  const [copie, setCopie] = useState(false);

  async function copierMotDePasse() {
    if (!request.password) return;
    try {
      await navigator.clipboard.writeText(request.password);
      setCopie(true);
    } catch {
      setCopie(false);
    }
  }

  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget && !request.password) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="alertdialog" aria-modal="true" aria-labelledby="info-dialog-title">
        <p id="info-dialog-title" style={{ whiteSpace: "pre-line" }}>{request.message}</p>
        {request.password && (
          <>
            <p className="generated-password" aria-label="Mot de passe généré">{groupePourAffichage(request.password)}</p>
            <p className="muted">À communiquer à la personne, il ne sera plus affiché.</p>
          </>
        )}
        <div className="form-actions">
          {request.password && (
            <Button variant="quiet" type="button" onClick={copierMotDePasse}>{copie ? "Copié !" : "Copier"}</Button>
          )}
          <Button type="button" onClick={onClose}>J’ai noté</Button>
        </div>
      </section>
    </div>
  );
}

// Remplace window.prompt : la saisie reste locale au composant, la validation métier reste à la charge de l'appelant.
// Le composant interne n'existe dans l'arbre que pendant qu'une demande est active, ce qui réinitialise
// naturellement sa saisie à chaque ouverture sans dépendre d'un effet.
export function PromptDialog({ request, onClose }: { request: PromptRequest | null; onClose: () => void }) {
  if (!request) return null;
  return <PromptDialogBody request={request} onClose={onClose} />;
}

function PromptDialogBody({ request, onClose }: { request: PromptRequest; onClose: () => void }) {
  const [value, setValue] = useState("");
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="dialog" aria-modal="true" aria-labelledby="prompt-dialog-title">
        <p id="prompt-dialog-title">{request.message}</p>
        <Field
          label=""
          aria-labelledby="prompt-dialog-title"
          type={request.inputType ?? "text"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <div className="form-actions">
          <Button variant="quiet" type="button" onClick={onClose}>Annuler</Button>
          <Button type="button" onClick={() => { const { onSubmit } = request; const submitted = value; onClose(); onSubmit(submitted); }}>Confirmer</Button>
        </div>
      </section>
    </div>
  );
}

