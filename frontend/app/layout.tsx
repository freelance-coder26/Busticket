import type { Metadata, Viewport } from "next";
import { Inter, Source_Serif_4 } from "next/font/google";
import "./globals.css";

// Inter reste net dans les petites tailles utilisées par les tableaux et libellés de l'admin,
// avec des chiffres alignés (utile pour les montants en GNF) et un bon support des accents français.
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

// Remplace Georgia/Times New Roman (polices système, absentes de la WebView Android qui embarque
// l'app receveur : leur rendu y dépendait d'un repli générique imprévisible) par une vraie police
// web, auto-hébergée, pensée pour l'écran — donc plus lisible et fiable sur tous les appareils.
const sourceSerif = Source_Serif_4({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Administration | Magbana",
  description: "Administration sécurisée de la billetterie de bus.",
};

// Sans cette déclaration, un téléphone (navigateur ou WebView Android/Capacitor) rend la page avec
// une largeur virtuelle desktop (~980px) et zoome pour tout faire rentrer : aucune media query
// mobile (globals.css, max-width 760px/420px) ne se déclenche alors réellement sur l'appareil.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`h-full antialiased ${inter.variable} ${sourceSerif.variable}`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
