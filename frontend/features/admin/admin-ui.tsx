import { useEffect, useRef, useState, type ReactNode } from "react";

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
  size,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "quiet" | "danger"; size?: "lg" }) {
  return <button className={`button button-${variant}${size ? ` button-${size}` : ""}`} {...props}>{children}</button>;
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

export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="muted">{description}</p></div><div className="page-heading-right">{action}<div className="heading-accent">M.</div></div></div>;
}

export function PanelTitle({ title, count }: { title: string; count: number }) {
  return <div className="panel-title"><h2>{title}</h2><span className="count-pill">{count}</span></div>;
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
export type ConfirmRequest = { message: string; onConfirm: () => void };
export type InfoRequest = { message: string };
export type PromptRequest = {
  message: string;
  onSubmit: (value: string) => void;
  inputType?: "text" | "password";
};

const FOCUSABLE_SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Piège le focus dans la boîte de dialogue tant qu'elle est montée, ferme sur Échap,
// et rend le focus à l'élément précédemment actif à la fermeture.
export function useDialogFocusTrap<T extends HTMLElement>(onClose: () => void) {
  const containerRef = useRef<T | null>(null);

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
        onClose();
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
  }, [onClose]);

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

function InfoDialogBody({ request, onClose }: { request: InfoRequest; onClose: () => void }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="alertdialog" aria-modal="true" aria-labelledby="info-dialog-title">
        <p id="info-dialog-title" style={{ whiteSpace: "pre-line" }}>{request.message}</p>
        <div className="form-actions">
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

