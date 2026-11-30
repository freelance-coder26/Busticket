// Liste centralisée des origines autorisées, partagée par le middleware CORS et la vérification anti-CSRF.
export const allowedOrigins = new Set([
  ...(process.env.WEB_ORIGIN ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
]);
