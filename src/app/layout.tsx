import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Plus Jakarta Sans (variable, pesos 200–800, licencia OFL en fonts/OFL.txt)
// incluida en el repo: con next/font/google el build la descarga de Google
// Fonts, y cuando esa descarga falla el build entero falla.
const plusJakarta = localFont({
  src: "./fonts/PlusJakartaSans-latin-variable.woff2",
  weight: "200 800",
  variable: "--font-plus-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ssave — Descarga Videos de YouTube y X",
  description:
    "Descarga videos (MP4) y audio (MP3) de YouTube y X (Twitter) de forma rápida y sencilla. Pega tu enlace y descarga al instante.",
  keywords: ["descargar video", "youtube mp3", "youtube mp4", "twitter video", "convertidor"],
  openGraph: {
    title: "ssave — Descarga Videos de YouTube y X",
    description: "Descarga videos y audio de tus plataformas favoritas.",
    type: "website",
  },
};

import { ThemeProvider } from "@/components/ThemeProvider";
import { LanguageProvider } from "@/contexts/LanguageContext";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={plusJakarta.variable}>
      <body className="antialiased font-sans" style={{ fontFamily: "var(--font-plus-jakarta), system-ui, sans-serif" }}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          <LanguageProvider>
            {children}
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
