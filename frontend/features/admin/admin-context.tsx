"use client";

// Remplace le prop drilling de 50+ props d'AdminApp vers AdminFeaturePages par un contexte : la liste d'état
// et de handlers reste exactement la même (aucun changement de logique métier), seul le mécanisme de
// transmission change, pour éviter de devoir toucher la signature des deux composants à chaque nouvelle feature.
import { createContext, useContext, type ReactNode } from "react";
import type { AdminFeaturePagesProps } from "./AdminFeaturePages";

const AdminContext = createContext<AdminFeaturePagesProps | null>(null);

export function AdminProvider({ value, children }: { value: AdminFeaturePagesProps; children: ReactNode }) {
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdminContext(): AdminFeaturePagesProps {
  const context = useContext(AdminContext);
  if (!context) throw new Error("useAdminContext doit être utilisé à l'intérieur d'un AdminProvider.");
  return context;
}
