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
  },
};

export default config;
