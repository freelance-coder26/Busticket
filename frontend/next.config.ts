import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  output: "export",
  // agentFeedback (désactivé) faisait transmettre des données "anonymisées" à chaque session d'agent IA sans
  // décision d'équipe visible ; agentUpgrade reste actif, c'est une fonctionnalité distincte (upgrades de
  // sécurité semi-automatisés) choisie et vérifiée dans une session précédente.
  experimental: {
    agentUpgrade: "security",
  },
  cacheComponents: false,
  partialPrefetching: false,
  turbopack: {
    root: path.resolve(process.cwd(), ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
