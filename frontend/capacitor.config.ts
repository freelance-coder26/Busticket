import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "gn.gorohitech.billetterie",
  appName: "Magbana",
  webDir: "out",
  android: {
    backgroundColor: "#f4f6fb",
  },
  // La base locale du receveur (ventes, montants, numéros de ticket) est chiffrée avec SQLCipher,
  // déjà embarqué par le plugin : voir frontend/features/receiver/sqlite-receiver-store.js, qui
  // provisionne la passphrase une seule fois (stockage sécurisé natif) avant toute connexion.
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: true,
    },
    // Mode "No Cloud" auto-hébergé (voir features/app-updater.ts) : aucune URL de service Capgo,
    // aucune vérification/téléchargement automatique par le plugin natif. C'est le code JS de l'app
    // qui interroge backend/src/routes/app-updates.js et pilote download()/next() lui-même, pour ne
    // jamais appliquer une mise à jour pendant une vente en cours chez le receveur.
    CapacitorUpdater: {
      autoUpdate: false,
    },
  },
};

export default config;
