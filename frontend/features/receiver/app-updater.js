// Mise à jour OTA de l'app receveur packagée en APK (Capacitor Updater, mode "No Cloud"
// auto-hébergé — voir capacitor.config.ts et backend/src/routes/app-updates.js). Hors app Android,
// ces deux fonctions ne font rien : les autres rôles tournent dans un navigateur ordinaire et n'ont
// jamais de bundle à mettre à jour par ce mécanisme.
import { Capacitor } from "@capacitor/core";
import { apiRequest, API_BASE } from "../../services/api.js";

const PLATEFORME = "android";

// Le checksum ne protège de rien si l'URL de téléchargement peut être interceptée/réécrite en même
// temps que la réponse qui le transporte (attaque MITM) : on refuse donc tout téléchargement de
// bundle hors HTTPS, sauf en développement local (localhost/127.0.0.1, jamais exposé à un réseau tiers).
function urlDeTelechargementSure(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

// À appeler le plus tôt possible au démarrage, avant tout appel réseau (voir notifyAppReady dans
// @capgo/capacitor-updater) : sans cet appel dans le délai configuré, le plugin croit que le bundle
// actuel a échoué à démarrer et revient automatiquement au précédent.
export async function confirmerDemarrageApp() {
  if (!Capacitor.isNativePlatform()) return;
  const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
  await CapacitorUpdater.notifyAppReady();
}

// Vérifie s'il existe une version plus récente que celle active, la télécharge et la programme pour
// la prochaine mise en arrière-plan de l'app (next(), jamais set()) : jamais d'application
// immédiate, qui couperait une vente en cours. Échec silencieux (hors ligne, serveur injoignable,
// aucune version publiée encore) : ce mécanisme ne doit jamais retarder ni bloquer la vente.
export async function verifierMiseAJour() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    const courant = await CapacitorUpdater.current();
    const disponible = await apiRequest(`/app-updates/${PLATEFORME}/latest`);
    if (disponible.version === courant.bundle.version) return;
    const url = `${API_BASE}${disponible.bundleUrl}`;
    if (!urlDeTelechargementSure(url)) {
      console.error(`Mise à jour OTA refusée : URL de téléchargement non chiffrée (${url}).`);
      return;
    }
    const bundle = await CapacitorUpdater.download({
      version: disponible.version,
      url,
      checksum: disponible.checksum,
    });
    await CapacitorUpdater.next({ id: bundle.id });
  } catch {
    // Échec silencieux : voir le commentaire ci-dessus.
  }
}
