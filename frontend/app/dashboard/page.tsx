"use client";

import { Suspense } from "react";
import AdminApp from "../../components/AdminApp";

export default function DashboardPage() {
  // AdminApp lit ?page=/&onglet= via useSearchParams (liens directs de la page Équipe, section 4) :
  // Next.js exige une limite Suspense autour de tout composant qui l'utilise, y compris en export statique.
  return (
    <Suspense fallback={<main className="loading-screen">Chargement…</main>}>
      <AdminApp />
    </Suspense>
  );
}
