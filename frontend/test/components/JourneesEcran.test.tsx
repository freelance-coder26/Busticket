import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import JourneesEcran from "../../features/receiver/JourneesEcran";

// La clôture de journée est définitive côté serveur (voir backend/src/services/journees.js) : un
// second appui explicite doit être nécessaire avant d'appeler onCloturerJournee, pour qu'un tap
// accidentel ne clôture pas la journée sans le vouloir.
test("clôturer la journée exige un second appui de confirmation avant d'appeler onCloturerJournee", () => {
  let appels = 0;
  render(
    <JourneesEcran
      rapportAffiche={null}
      etatJournee={{ peutCloturer: true, code: null, raison: null, dateJour: "2026-12-05", trajetsEligibles: 3 }}
      online={true}
      loading={false}
      onCloturerJournee={() => { appels += 1; }}
      onVoirDernierRapport={() => {}}
      onFermerRapport={() => {}}
    />,
  );
  try {
    fireEvent.click(screen.getByRole("button", { name: "Clôturer la journée" }));
    assert.equal(appels, 0, "le premier appui ne doit pas encore clôturer");
    assert.ok(screen.getByText(/définitive/));

    fireEvent.click(screen.getByRole("button", { name: "Confirmer la clôture de la journée" }));
    assert.equal(appels, 1, "le second appui doit clôturer");
  } finally {
    cleanup();
  }
});

test("le bouton Annuler revient à l'état initial sans appeler onCloturerJournee", () => {
  let appels = 0;
  render(
    <JourneesEcran
      rapportAffiche={null}
      etatJournee={{ peutCloturer: true, code: null, raison: null, dateJour: "2026-12-05", trajetsEligibles: 1 }}
      online={true}
      loading={false}
      onCloturerJournee={() => { appels += 1; }}
      onVoirDernierRapport={() => {}}
      onFermerRapport={() => {}}
    />,
  );
  try {
    fireEvent.click(screen.getByRole("button", { name: "Clôturer la journée" }));
    fireEvent.click(screen.getByText("Annuler"));
    assert.equal(appels, 0);
    assert.ok(screen.getByRole("button", { name: "Clôturer la journée" }));
  } finally {
    cleanup();
  }
});
