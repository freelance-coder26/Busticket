"use client";

// Page "Équipe" (section 4 du cahier des charges) : deux (ou quatre, pour le transporteur) catégories de
// comptes très différentes — chauffeurs sans compte ni connexion d'un côté, comptes applicatifs de
// l'autre — affichées sous les mêmes onglets. Volontairement autonome (ne passe pas par AdminContext,
// comme Dashboard) : chaque onglet charge ses propres données, pour ne pas complexifier l'état déjà
// chargé d'AdminApp avec une mécanique de filtres supplémentaire.
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../../../services/api.js";
import { ongletsEquipePourRole } from "../../../../shared/admin-utils.js";
import {
  BusIcon, Button, Empty, Field, FormDialog, PageHeading, Pagination, Panel, RowMenu, SearchIcon, SelectField, Table, useDialogFocusTrap,
} from "../admin-ui";
import type { Account, Bus, Chauffeur, CompteursChauffeurs, ConflitAttribution } from "../types";

type Props = {
  role: string;
  onglet: string;
  onOngletChange: (onglet: string) => void;
  requestConfirm: (message: string, onConfirm: () => void) => void;
  requestInfo: (message: string, password?: string) => void;
  setError: (message: string) => void;
};

const LABELS_ONGLET: Record<string, string> = {
  chauffeurs: "Chauffeurs",
  receveurs: "Receveurs",
  gestionnaires: "Gestionnaires",
  controleurs: "Contrôleurs",
};

// Le bouton principal jaune change de libellé selon l'onglet actif (section 4 du cahier des charges) :
// « Ajouter un chauffeur » / « Ajouter un receveur » / etc.
const LABELS_AJOUT: Record<string, string> = {
  chauffeurs: "Ajouter un chauffeur",
  receveurs: "Ajouter un receveur",
  gestionnaires: "Ajouter un gestionnaire",
  controleurs: "Ajouter un contrôleur",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}
function errorDetails<T>(error: unknown): T | undefined {
  return error instanceof Error && "details" in error ? ((error as { details?: T }).details) : undefined;
}

// Deux initiales à partir du nom complet (« Alpha Barry » → « AB »), pour l'avatar de chaque ligne de
// tableau (maquette Équipe) : même esprit que l'avatar de la sidebar/topbar, sans en dépendre.
function initiales(nomComplet: string): string {
  return nomComplet.trim().split(/\s+/).map((mot) => mot[0] ?? "").join("").slice(0, 2).toUpperCase();
}

export default function EquipeEcran({ role, onglet, onOngletChange, requestConfirm, requestInfo, setError }: Props) {
  const onglets = useMemo(() => ongletsEquipePourRole(role) as string[], [role]);
  const activeOnglet = onglets.includes(onglet) ? onglet : (onglets[0] ?? "");
  // Le formulaire d'ajout reste masqué tant qu'on n'a pas appuyé sur le bouton (section 4) : jamais
  // affiché par défaut.
  const [showForm, setShowForm] = useState(false);
  // Total de chaque catégorie, affiché à côté du libellé de son onglet (maquette : « Chauffeurs 26 ») :
  // rapporté par l'onglet actif une fois chargé, conservé ensuite pour les onglets déjà visités.
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Un lien ouvert directement sur un onglet que ce rôle n'a pas (ex. ?onglet=gestionnaires pour un
  // gestionnaire) retombe silencieusement sur le premier onglet autorisé.
  useEffect(() => {
    if (activeOnglet && activeOnglet !== onglet) onOngletChange(activeOnglet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  function selectOnglet(id: string) {
    setShowForm(false);
    onOngletChange(id);
  }
  function reportCount(id: string) {
    return (n: number) => setCounts((current) => (current[id] === n ? current : { ...current, [id]: n }));
  }

  return (
    <>
      <PageHeading
        eyebrow="ÉQUIPE"
        title="Équipe"
        description="Chauffeurs et receveurs de votre flotte, au même endroit."
        action={<Button onClick={() => setShowForm(true)}>+ {LABELS_AJOUT[activeOnglet]}</Button>}
      />
      <div className="equipe-tabs" role="tablist" aria-label="Catégories de l'équipe">
        {onglets.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeOnglet === id}
            className={`equipe-tab ${activeOnglet === id ? "active" : ""}`}
            onClick={() => selectOnglet(id)}
          >
            {LABELS_ONGLET[id]}
            {counts[id] !== undefined && <span className="equipe-tab-count">{counts[id]}</span>}
          </button>
        ))}
      </div>
      {activeOnglet === "chauffeurs" && (
        <ChauffeursOnglet showForm={showForm} onCloseForm={() => setShowForm(false)} onCount={reportCount("chauffeurs")} requestConfirm={requestConfirm} setError={setError} />
      )}
      {activeOnglet === "receveurs" && (
        <ComptesOnglet role="RECEVEUR" titre="Receveurs" showForm={showForm} onCloseForm={() => setShowForm(false)} onCount={reportCount("receveurs")} requestConfirm={requestConfirm} requestInfo={requestInfo} setError={setError} />
      )}
      {activeOnglet === "gestionnaires" && (
        <ComptesOnglet role="GESTIONNAIRE" titre="Gestionnaires" showForm={showForm} onCloseForm={() => setShowForm(false)} onCount={reportCount("gestionnaires")} requestConfirm={requestConfirm} requestInfo={requestInfo} setError={setError} />
      )}
      {activeOnglet === "controleurs" && (
        <ComptesOnglet role="CONTROLEUR" titre="Contrôleurs" showForm={showForm} onCloseForm={() => setShowForm(false)} onCount={reportCount("controleurs")} requestConfirm={requestConfirm} requestInfo={requestInfo} setError={setError} />
      )}
    </>
  );
}

// ============================= Onglet Chauffeurs =============================

const FILTRES_CHAUFFEURS: { id: string; label: string; compteurKey: keyof CompteursChauffeurs }[] = [
  { id: "tous", label: "Tous", compteurKey: "tous" },
  { id: "en_poste", label: "En poste", compteurKey: "enPoste" },
  { id: "sans_bus", label: "Sans bus", compteurKey: "sansBus" },
  { id: "inactifs", label: "Inactifs", compteurKey: "inactifs" },
];

function ChauffeursOnglet({ showForm, onCloseForm, onCount, requestConfirm, setError }: {
  showForm: boolean; onCloseForm: () => void; onCount: (n: number) => void;
  requestConfirm: Props["requestConfirm"]; setError: Props["setError"];
}) {
  const [rows, setRows] = useState<Chauffeur[]>([]);
  const [compteurs, setCompteurs] = useState<CompteursChauffeurs>({ tous: 0, enPoste: 0, sansBus: 0, inactifs: 0 });
  const [buses, setBuses] = useState<Bus[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statut, setStatut] = useState("tous");
  const [recherche, setRecherche] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Chauffeur | null>(null);
  const [nom, setNom] = useState("");
  const [telephone, setTelephone] = useState("");
  const [adresse, setAdresse] = useState("");
  const [dateNaissance, setDateNaissance] = useState("");
  const [numeroPermis, setNumeroPermis] = useState("");
  const [changingBus, setChangingBus] = useState<Chauffeur | null>(null);
  const [remplacement, setRemplacement] = useState<null | {
    chauffeurId: string; chauffeurNom: string; busId: string; busLabel: string;
    chauffeurActuelDuBus: ConflitAttribution["chauffeurActuelDuBus"];
    busActuelDuChauffeur: ConflitAttribution["busActuelDuChauffeur"];
  }>(null);

  async function load() {
    setLoading(true);
    try {
      const query = new URLSearchParams({ page: String(page), limit: "50", statut });
      if (recherche.trim()) query.set("recherche", recherche.trim());
      const [chauffeursResult, busResult] = await Promise.all([
        apiRequest<{ chauffeurs: Chauffeur[]; compteurs: CompteursChauffeurs; total: number }>(`/chauffeurs?${query.toString()}`),
        apiRequest<{ bus: Bus[] }>("/bus?limit=100"),
      ]);
      setRows(chauffeursResult.chauffeurs);
      setCompteurs(chauffeursResult.compteurs);
      setTotal(chauffeursResult.total);
      setBuses(busResult.bus);
      onCount(chauffeursResult.compteurs.tous);
    } catch (error) {
      setError(errorMessage(error, "Le chargement des chauffeurs a échoué."));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statut]);

  function appliquerRecherche() {
    setPage(1);
    void load();
  }

  const formVisible = showForm || editing !== null;
  const closeForm = useCallback(() => {
    setEditing(null);
    setNom("");
    setTelephone("");
    setAdresse("");
    setDateNaissance("");
    setNumeroPermis("");
    onCloseForm();
  }, [onCloseForm]);

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    try {
      // Facultatifs : absents du corps à la création s'ils sont vides (le serveur refuse null hors
      // modification), mais explicitement remis à null en modification pour permettre de les effacer.
      const champsFacultatifs: Record<string, string | null> = {};
      if (adresse.trim() || editing) champsFacultatifs.adresse = adresse.trim() || null;
      if (dateNaissance || editing) champsFacultatifs.dateNaissance = dateNaissance || null;
      if (numeroPermis.trim() || editing) champsFacultatifs.numeroPermis = numeroPermis.trim() || null;
      if (editing) {
        await apiRequest(`/chauffeurs/${editing.id}`, { method: "PATCH", body: { nomComplet: nom.trim(), telephone: telephone.trim(), ...champsFacultatifs } });
      } else {
        await apiRequest("/chauffeurs", { method: "POST", body: { nomComplet: nom.trim(), telephone: telephone.trim(), ...champsFacultatifs } });
      }
      closeForm();
      await load();
    } catch (error) {
      setError(errorMessage(error, "L’enregistrement a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function toggleActif(chauffeur: Chauffeur) {
    setLoading(true);
    try {
      await apiRequest(`/chauffeurs/${chauffeur.id}`, { method: "PATCH", body: { actif: !chauffeur.actif } });
      await load();
    } catch (error) {
      setError(errorMessage(error, "L’opération a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function retirerDuBus(chauffeur: Chauffeur) {
    setLoading(true);
    try {
      await apiRequest(`/chauffeurs/${chauffeur.id}/attribution`, { method: "DELETE" });
      await load();
    } catch (error) {
      setError(errorMessage(error, "Le retrait a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function attribuer(chauffeur: Chauffeur, busId: string, confirmerRemplacement = false) {
    const bus = buses.find((candidate) => candidate.id === busId);
    setLoading(true);
    try {
      await apiRequest(`/chauffeurs/${chauffeur.id}/attribution`, {
        method: "POST",
        body: { busId, ...(confirmerRemplacement ? { confirmerRemplacement: true } : {}) },
      });
      await load();
    } catch (error) {
      if (errorCode(error) === "ATTRIBUTION_CONFLIT") {
        const details = errorDetails<ConflitAttribution>(error);
        setRemplacement({
          chauffeurId: chauffeur.id,
          chauffeurNom: chauffeur.nomComplet,
          busId,
          busLabel: bus ? `${bus.code} · ${bus.nom}` : "ce bus",
          chauffeurActuelDuBus: details?.chauffeurActuelDuBus ?? null,
          busActuelDuChauffeur: details?.busActuelDuChauffeur ?? null,
        });
      } else {
        setError(errorMessage(error, "L’attribution a échoué."));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {formVisible && (
        <ChauffeurFormDialog
          editing={editing !== null}
          nom={nom}
          telephone={telephone}
          adresse={adresse}
          dateNaissance={dateNaissance}
          numeroPermis={numeroPermis}
          loading={loading}
          onNomChange={setNom}
          onTelephoneChange={setTelephone}
          onAdresseChange={setAdresse}
          onDateNaissanceChange={setDateNaissance}
          onNumeroPermisChange={setNumeroPermis}
          onSubmit={submitForm}
          onClose={closeForm}
        />
      )}
      <Panel className="equipe-filterbar">
        <div className="status-filters">
          {FILTRES_CHAUFFEURS.map((filtre) => (
            <button
              key={filtre.id}
              type="button"
              className={`status-filter-chip ${statut === filtre.id ? "active" : ""}`}
              onClick={() => { setStatut(filtre.id); setPage(1); }}
            >
              {filtre.label} <span className="status-filter-count">{compteurs[filtre.compteurKey]}</span>
            </button>
          ))}
        </div>
        <div className="equipe-search">
          <SearchIcon size={15} />
          <input
            aria-label="Rechercher un chauffeur"
            placeholder="Rechercher un chauffeur"
            value={recherche}
            onChange={(event) => setRecherche(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") appliquerRecherche(); }}
            onBlur={appliquerRecherche}
          />
        </div>
      </Panel>
      <Panel>
        {rows.length === 0 ? <Empty>Aucun chauffeur pour ce filtre.</Empty> : (
          <Table>
            <thead><tr><th>CHAUFFEUR</th><th>TÉLÉPHONE</th><th>BUS ATTRIBUÉ</th><th>DEPUIS LE</th><th>STATUT</th><th /></tr></thead>
            <tbody>{rows.map((chauffeur) => (
              <tr key={chauffeur.id}>
                <td><div className="table-person"><span className="avatar">{initiales(chauffeur.nomComplet)}</span><div><strong>{chauffeur.nomComplet}</strong><small className="table-sub">{chauffeur.matricule}</small></div></div></td>
                <td>{chauffeur.telephone}</td>
                <td>
                  {chauffeur.bus ? (
                    <span className="bus-chip-display"><BusIcon size={14} />{chauffeur.bus.nom} <span className="code-pill">{chauffeur.bus.code}</span></span>
                  ) : chauffeur.actif ? (
                    <>
                      <span className="muted">Aucun bus</span>
                      <select
                        aria-label={`Attribuer un bus à ${chauffeur.nomComplet}`}
                        className="attribuer-select"
                        value=""
                        disabled={loading}
                        onChange={(event) => { if (event.target.value) void attribuer(chauffeur, event.target.value); }}
                      >
                        <option value="" disabled hidden>Attribuer</option>
                        {buses.filter((bus) => bus.actif).map((bus) => <option key={bus.id} value={bus.id}>{bus.code} · {bus.nom}</option>)}
                      </select>
                    </>
                  ) : "—"}
                </td>
                <td>{chauffeur.depuisLe ?? "—"}</td>
                <td>
                  <span className={`status ${chauffeur.statut === "EN_POSTE" ? "status-active" : chauffeur.statut === "SANS_BUS" ? "status-warning" : "status-neutral"}`}>
                    {chauffeur.statut === "EN_POSTE" ? "En poste" : chauffeur.statut === "SANS_BUS" ? "Sans bus" : "Inactif"}
                  </span>
                </td>
                <td className="row-actions">
                  <RowMenu
                    label={`Actions pour ${chauffeur.nomComplet}`}
                    actions={[
                      {
                        label: "Modifier",
                        onClick: () => {
                          setEditing(chauffeur);
                          setNom(chauffeur.nomComplet);
                          setTelephone(chauffeur.telephone);
                          setAdresse(chauffeur.adresse ?? "");
                          setDateNaissance(chauffeur.dateNaissance ?? "");
                          setNumeroPermis(chauffeur.numeroPermis ?? "");
                        },
                      },
                      chauffeur.bus && chauffeur.actif ? { label: "Changer de bus", onClick: () => setChangingBus(chauffeur) } : null,
                      chauffeur.bus ? { label: "Retirer du bus", onClick: () => requestConfirm(`Retirer ${chauffeur.nomComplet} de ${chauffeur.bus!.code} ?`, () => void retirerDuBus(chauffeur)) } : null,
                      {
                        label: chauffeur.actif ? "Désactiver" : "Réactiver",
                        danger: chauffeur.actif,
                        onClick: () => requestConfirm(`Confirmer la ${chauffeur.actif ? "désactivation" : "réactivation"} de ${chauffeur.nomComplet} ?`, () => void toggleActif(chauffeur)),
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <Pagination page={page} total={total} pageSize={50} loading={loading} onChange={setPage} />
      </Panel>
      {changingBus && (
        <ChoisirBusDialog
          titre={`Changer le bus de ${changingBus.nomComplet}`}
          buses={buses}
          onClose={() => setChangingBus(null)}
          onChoose={(busId) => { const cible = changingBus; setChangingBus(null); void attribuer(cible, busId); }}
        />
      )}
      {remplacement && (
        <AttributionConfirmDialog
          state={remplacement}
          onCancel={() => setRemplacement(null)}
          onConfirm={() => {
            const chauffeur = rows.find((candidate) => candidate.id === remplacement.chauffeurId);
            const target = remplacement;
            setRemplacement(null);
            if (chauffeur) void attribuer(chauffeur, target.busId, true);
          }}
        />
      )}
    </>
  );
}

function ChoisirBusDialog({ titre, buses, onChoose, onClose }: { titre: string; buses: Bus[]; onChoose: (busId: string) => void; onClose: () => void }) {
  const [busId, setBusId] = useState("");
  return (
    <FormDialog title={titre} onClose={onClose}>
      <SelectField label="Nouveau bus" value={busId} onChange={(event) => setBusId(event.target.value)}>
        <option value="">Choisir un bus</option>
        {buses.filter((bus) => bus.actif).map((bus) => <option key={bus.id} value={bus.id}>{bus.code} · {bus.nom}</option>)}
      </SelectField>
      <div className="form-actions">
        <Button variant="quiet" type="button" onClick={onClose}>Annuler</Button>
        <Button type="button" disabled={!busId} onClick={() => onChoose(busId)}>Confirmer</Button>
      </div>
    </FormDialog>
  );
}

function AttributionConfirmDialog({ state, onCancel, onConfirm }: {
  state: {
    chauffeurNom: string; busLabel: string;
    chauffeurActuelDuBus: ConflitAttribution["chauffeurActuelDuBus"];
    busActuelDuChauffeur: ConflitAttribution["busActuelDuChauffeur"];
  };
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onCancel);
  return (
    <div className="detail-overlay replace-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog replace-dialog" role="alertdialog" aria-modal="true" aria-labelledby="replace-title">
        <span className="replace-handle" aria-hidden="true" />
        <h2 id="replace-title">Confirmer le remplacement</h2>
        <div className="replace-grid">
          <div className="replace-col">
            <span className="replace-col-label">AVANT</span>
            <p>Bus <strong>{state.busLabel}</strong> : {state.chauffeurActuelDuBus ? <>conduit par <strong>{state.chauffeurActuelDuBus.nomComplet}</strong></> : "libre"}</p>
            <p><strong>{state.chauffeurNom}</strong> : {state.busActuelDuChauffeur ? <>conduit {state.busActuelDuChauffeur.code}</> : "sans bus"}</p>
          </div>
          <div className="replace-col">
            <span className="replace-col-label">APRÈS</span>
            <p>Bus <strong>{state.busLabel}</strong> : conduit par <strong>{state.chauffeurNom}</strong></p>
            {state.chauffeurActuelDuBus && <p><strong>{state.chauffeurActuelDuBus.nomComplet}</strong> : sans bus</p>}
          </div>
        </div>
        <div className="form-actions">
          <Button variant="quiet" type="button" onClick={onCancel}>Annuler</Button>
          <Button type="button" onClick={onConfirm}>Confirmer le remplacement</Button>
        </div>
      </section>
    </div>
  );
}

// Formulaire d'ajout/modification d'un chauffeur, en fenêtre modale : masqué tant que le bouton
// « + Ajouter un chauffeur » (ou « Modifier ») n'a pas été actionné (section 4 du cahier des charges).
function ChauffeurFormDialog({
  editing, nom, telephone, adresse, dateNaissance, numeroPermis, loading,
  onNomChange, onTelephoneChange, onAdresseChange, onDateNaissanceChange, onNumeroPermisChange, onSubmit, onClose,
}: {
  editing: boolean; nom: string; telephone: string; adresse: string; dateNaissance: string; numeroPermis: string; loading: boolean;
  onNomChange: (value: string) => void; onTelephoneChange: (value: string) => void;
  onAdresseChange: (value: string) => void; onDateNaissanceChange: (value: string) => void; onNumeroPermisChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void;
}) {
  return (
    <FormDialog title={editing ? "Modifier le chauffeur" : "Ajouter un chauffeur"} onClose={onClose}>
      <form className="form-grid" onSubmit={onSubmit}>
        <Field label="Nom complet" value={nom} onChange={(event) => onNomChange(event.target.value)} required autoFocus />
        <Field label="Téléphone" placeholder="+224 6XX XX XX XX" value={telephone} onChange={(event) => onTelephoneChange(event.target.value)} required />
        <Field label="Adresse (facultatif)" value={adresse} onChange={(event) => onAdresseChange(event.target.value)} />
        <Field label="Date de naissance (facultatif)" type="date" value={dateNaissance} onChange={(event) => onDateNaissanceChange(event.target.value)} />
        <Field label="Numéro de permis (facultatif)" value={numeroPermis} onChange={(event) => onNumeroPermisChange(event.target.value)} />
        {!editing && <p className="muted">Le matricule est généré automatiquement à la création.</p>}
        <div className="form-actions">
          <Button variant="quiet" type="button" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={loading}>{editing ? "Enregistrer" : "Ajouter un chauffeur"}</Button>
        </div>
      </form>
    </FormDialog>
  );
}

// ============================= Onglets Receveurs / Gestionnaires / Contrôleurs =============================
// Même modèle Utilisateur, même endpoint /utilisateurs qu'avant (aucun changement du modèle ou du
// formulaire receveur, hors périmètre, section 7) : seule change la place dans la navigation.

type ComptesRole = "RECEVEUR" | "GESTIONNAIRE" | "CONTROLEUR";

// Filtres par statut (section 4 pour les receveurs ; généralisé aux gestionnaires/contrôleurs pour la
// même cohérence visuelle que les chauffeurs), calculés côté client sur la liste déjà chargée.
const FILTRES_RECEVEUR: { id: string; label: string; test: (account: Account) => boolean }[] = [
  { id: "tous", label: "Tous", test: () => true },
  { id: "en_service", label: "En service", test: (account) => Boolean(account.enServiceAujourdHui) },
  { id: "hors_service", label: "Hors service", test: (account) => !account.enServiceAujourdHui },
];
const FILTRES_COMPTE: { id: string; label: string; test: (account: Account) => boolean }[] = [
  { id: "tous", label: "Tous", test: () => true },
  { id: "actifs", label: "Actifs", test: (account) => account.actif },
  { id: "inactifs", label: "Inactifs", test: (account) => !account.actif },
];

// Même principe que ChauffeurFormDialog : masqué tant que le bouton « + Ajouter… » (ou « Modifier »)
// n'a pas été actionné. Le formulaire du compte receveur lui-même reste strictement inchangé (hors
// périmètre, section 7) : seuls son déclenchement et son habillage changent.
function CompteFormDialog({ role, titre, editing, nom, login, telephone, busId, buses, loading, onNomChange, onLoginChange, onTelephoneChange, onBusIdChange, onSubmit, onClose }: {
  role: ComptesRole; titre: string; editing: boolean; nom: string; login: string; telephone: string; busId: string; buses: Bus[]; loading: boolean;
  onNomChange: (value: string) => void; onLoginChange: (value: string) => void; onTelephoneChange: (value: string) => void; onBusIdChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void;
}) {
  const titreSingulier = titre.toLowerCase().replace(/s$/, "");
  return (
    <FormDialog title={editing ? `Modifier le ${titreSingulier}` : `Ajouter un ${titreSingulier}`} onClose={onClose}>
      <form className="form-grid" onSubmit={onSubmit}>
        <Field label="Nom complet" value={nom} onChange={(event) => onNomChange(event.target.value)} required autoFocus />
        {!editing && <Field label="Identifiant" value={login} onChange={(event) => onLoginChange(event.target.value)} required />}
        <Field label="Téléphone (facultatif)" value={telephone} onChange={(event) => onTelephoneChange(event.target.value)} />
        {role === "RECEVEUR" && (
          <label className="field">
            <span>Bus attribué (facultatif)</span>
            <select value={busId} onChange={(event) => onBusIdChange(event.target.value)}>
              <option value="">Non attribué</option>
              {buses.filter((bus) => bus.actif).map((bus) => <option key={bus.id} value={bus.id}>{bus.code} · {bus.nom}</option>)}
            </select>
          </label>
        )}
        {!editing && <p className="muted">Le mot de passe est généré automatiquement et affiché une seule fois à la création.</p>}
        <div className="form-actions">
          <Button variant="quiet" type="button" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={loading}>{editing ? "Enregistrer" : "Créer le compte"}</Button>
        </div>
      </form>
    </FormDialog>
  );
}

function ComptesOnglet({ role, titre, showForm, onCloseForm, onCount, requestConfirm, requestInfo, setError }: {
  role: ComptesRole; titre: string; showForm: boolean; onCloseForm: () => void; onCount: (n: number) => void;
  requestConfirm: Props["requestConfirm"]; requestInfo: Props["requestInfo"]; setError: Props["setError"];
}) {
  const [rows, setRows] = useState<Account[]>([]);
  const [buses, setBuses] = useState<Bus[]>([]);
  const [loading, setLoading] = useState(false);
  const [statut, setStatut] = useState("tous");
  const [recherche, setRecherche] = useState("");
  const [editing, setEditing] = useState<Account | null>(null);
  const [changingBus, setChangingBus] = useState<Account | null>(null);
  const [nom, setNom] = useState("");
  const [login, setLogin] = useState("");
  const [telephone, setTelephone] = useState("");
  const [busId, setBusId] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [usersResult, busResult] = await Promise.all([
        apiRequest<{ utilisateurs: Account[] }>("/utilisateurs?limit=100"),
        role === "RECEVEUR" ? apiRequest<{ bus: Bus[] }>("/bus?limit=100") : Promise.resolve({ bus: [] as Bus[] }),
      ]);
      const comptes = usersResult.utilisateurs.filter((account) => account.role === role);
      setRows(comptes);
      setBuses(busResult.bus);
      onCount(comptes.length);
    } catch (error) {
      setError(errorMessage(error, "Le chargement a échoué."));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  function resetForm() {
    setEditing(null);
    setNom("");
    setLogin("");
    setTelephone("");
    setBusId("");
    onCloseForm();
  }
  const formVisible = showForm || editing !== null;

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    try {
      if (editing) {
        await apiRequest(`/utilisateurs/${editing.id}`, {
          method: "PATCH",
          body: { nom: nom.trim(), telephone: telephone.trim() || null, ...(role === "RECEVEUR" ? { busId: busId || null } : {}) },
        });
        resetForm();
        await load();
      } else {
        const result = await apiRequest<{ utilisateur: { motDePasseGenere?: string } }>("/utilisateurs", {
          method: "POST",
          body: {
            nom: nom.trim(), login: login.trim(), role,
            ...(telephone.trim() ? { telephone: telephone.trim() } : {}),
            ...(role === "RECEVEUR" && busId ? { busId } : {}),
          },
        });
        resetForm();
        await load();
        if (result.utilisateur.motDePasseGenere) {
          requestInfo("Compte créé.", result.utilisateur.motDePasseGenere);
        }
      }
    } catch (error) {
      setError(errorMessage(error, "L’enregistrement a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function toggleActif(account: Account) {
    setLoading(true);
    try {
      await apiRequest(`/utilisateurs/${account.id}`, { method: "PATCH", body: { actif: !account.actif } });
      await load();
    } catch (error) {
      setError(errorMessage(error, "L’opération a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function resetPassword(account: Account) {
    setLoading(true);
    try {
      const result = await apiRequest<{ utilisateur: { motDePasseGenere?: string } }>(`/utilisateurs/${account.id}`, {
        method: "PATCH",
        body: { reinitialiserMotDePasse: true },
      });
      if (result.utilisateur.motDePasseGenere) {
        requestInfo(`Nouveau mot de passe de ${account.nom}.`, result.utilisateur.motDePasseGenere);
      }
    } catch (error) {
      setError(errorMessage(error, "La réinitialisation a échoué."));
    } finally {
      setLoading(false);
    }
  }

  async function changerBus(account: Account, nextBusId: string) {
    setLoading(true);
    try {
      await apiRequest(`/utilisateurs/${account.id}`, { method: "PATCH", body: { busId: nextBusId || null } });
      await load();
    } catch (error) {
      setError(errorMessage(error, "L’attribution a échoué."));
    } finally {
      setLoading(false);
    }
  }

  const filtres = role === "RECEVEUR" ? FILTRES_RECEVEUR : FILTRES_COMPTE;
  const parStatut = rows.filter((account) => (filtres.find((filtre) => filtre.id === statut) ?? filtres[0]).test(account));
  const query = recherche.trim().toLocaleLowerCase("fr-FR");
  const filtered = query
    ? parStatut.filter((account) => `${account.nom} ${account.login} ${account.telephone ?? ""}`.toLocaleLowerCase("fr-FR").includes(query))
    : parStatut;

  return (
    <>
      {formVisible && (
        <CompteFormDialog
          role={role}
          titre={titre}
          editing={editing !== null}
          nom={nom}
          login={login}
          telephone={telephone}
          busId={busId}
          buses={buses}
          loading={loading}
          onNomChange={setNom}
          onLoginChange={setLogin}
          onTelephoneChange={setTelephone}
          onBusIdChange={setBusId}
          onSubmit={submitForm}
          onClose={resetForm}
        />
      )}
      <Panel className="equipe-filterbar">
        <div className="status-filters">
          {filtres.map((filtre) => (
            <button
              key={filtre.id}
              type="button"
              className={`status-filter-chip ${statut === filtre.id ? "active" : ""}`}
              onClick={() => setStatut(filtre.id)}
            >
              {filtre.label} <span className="status-filter-count">{rows.filter(filtre.test).length}</span>
            </button>
          ))}
        </div>
        <div className="equipe-search">
          <SearchIcon size={15} />
          <input
            aria-label={`Rechercher un ${titre.toLowerCase().replace(/s$/, "")}`}
            placeholder={`Rechercher un ${titre.toLowerCase().replace(/s$/, "")}`}
            value={recherche}
            onChange={(event) => setRecherche(event.target.value)}
          />
        </div>
      </Panel>
      <Panel>
        {filtered.length === 0 ? <Empty>{recherche.trim() ? "Aucun résultat pour cette recherche." : "Aucun compte pour ce filtre."}</Empty> : (
          <Table>
            <thead><tr>
              <th>{titre.slice(0, -1).toUpperCase()}</th><th>TÉLÉPHONE</th>
              {role === "RECEVEUR" && <><th>BUS AFFECTÉ</th><th>AUJOURD’HUI</th></>}
              <th>STATUT</th><th />
            </tr></thead>
            <tbody>{filtered.map((account) => {
              const bus = buses.find((candidate) => candidate.id === account.busId) ?? account.busAttribue ?? null;
              return (
              <tr key={account.id}>
                <td><div className="table-person"><span className="avatar">{initiales(account.nom)}</span><div><strong>{account.nom}</strong><small className="table-sub">{account.login}</small></div></div></td>
                <td>{account.telephone ?? "—"}</td>
                {role === "RECEVEUR" && (
                  <>
                    <td>
                      {bus ? (
                        <span className="bus-chip-display"><BusIcon size={14} />{bus.nom} <span className="code-pill">{bus.code}</span></span>
                      ) : (
                        <>
                          <span className="muted">Aucun bus</span>
                          <select
                            aria-label={`Attribuer un bus à ${account.nom}`}
                            className="attribuer-select"
                            value=""
                            disabled={loading}
                            onChange={(event) => { if (event.target.value) void changerBus(account, event.target.value); }}
                          >
                            <option value="" disabled hidden>Attribuer</option>
                            {buses.filter((candidate) => candidate.actif).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.code} · {candidate.nom}</option>)}
                          </select>
                        </>
                      )}
                    </td>
                    <td><span className={`status ${account.enServiceAujourdHui ? "status-active" : "status-neutral"}`}>{account.enServiceAujourdHui ? "En service" : "Hors service"}</span></td>
                  </>
                )}
                <td><span className={`status ${account.actif ? "status-active" : "status-inactive"}`}>{account.actif ? "Actif" : "Inactif"}</span></td>
                <td className="row-actions">
                  <RowMenu
                    label={`Actions pour ${account.nom}`}
                    actions={[
                      { label: "Modifier", onClick: () => { setEditing(account); setNom(account.nom); setTelephone(account.telephone ?? ""); setBusId(account.busId ?? ""); } },
                      role === "RECEVEUR" && bus ? { label: "Changer de bus", onClick: () => setChangingBus(account) } : null,
                      role === "RECEVEUR" && bus ? { label: "Retirer du bus", onClick: () => requestConfirm(`Retirer ${account.nom} de ${bus.code} ?`, () => void changerBus(account, "")) } : null,
                      { label: "Réinitialiser le mot de passe", onClick: () => requestConfirm(`Réinitialiser le mot de passe de ${account.nom} ? Un nouveau mot de passe sera généré.`, () => void resetPassword(account)) },
                      {
                        label: account.actif ? "Désactiver" : "Réactiver",
                        danger: account.actif,
                        onClick: () => requestConfirm(`Confirmer la ${account.actif ? "désactivation" : "réactivation"} de ${account.nom} ?`, () => void toggleActif(account)),
                      },
                    ]}
                  />
                </td>
              </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Panel>
      {changingBus && (
        <ChoisirBusDialog
          titre={`Changer le bus de ${changingBus.nom}`}
          buses={buses}
          onClose={() => setChangingBus(null)}
          onChoose={(nextBusId) => { const cible = changingBus; setChangingBus(null); void changerBus(cible, nextBusId); }}
        />
      )}
    </>
  );
}
