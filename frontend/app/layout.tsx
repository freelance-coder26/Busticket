import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Inter reste net dans les petites tailles utilisées par les tableaux et libellés de l'admin,
// avec des chiffres alignés (utile pour les montants en GNF) et un bon support des accents français.
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Administration | Gorohitech Billetterie",
  description: "Administration sécurisée de la billetterie de bus.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`h-full antialiased ${inter.variable}`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
