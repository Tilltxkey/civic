/**
 * layout.tsx 
 * ─────────────────────────────────────────────────────────────
 * RESTORED TO ORIGINAL + NOTCH FIX
 * ─────────────────────────────────────────────────────────────
 */

import type { Metadata, Viewport } from "next";
import { DM_Sans, DM_Mono } from "next/font/google";
import "./globals.css";
import { LangProvider } from "./components/LangContext";
import { ThemeProvider } from "./components/ThemeContext";
import { ProfileProvider } from "./components/ProfileContext";

// [PWA COMPONENTS]
import ServiceWorkerLoader from "./components/ServiceWorkerLoader";
import InstallPrompt from "./components/InstallPrompt";

const sans = DM_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--f-sans",
  display: "swap",
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--f-mono",
  display: "swap",
});

// Inside layout.tsx

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  // THIS IS THE KEY: It removes the bottom line by covering the whole screen
  viewportFit: "cover", 
};

export const metadata: Metadata = {
  metadataBase: new URL("https://civicfdse.vercel.app"),
  title: "Civic",
  description: "La plateforme électorale et académique de l'UEH : posts, élections et vie de campus.",
  manifest: "/manifest.json",

  // Favicon shown by WhatsApp at the right of link previews (X's logo in your screenshot) and in browser tabs.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },

  appleWebApp: {
    capable: true,
    title: "Civic",
    // 'black-translucent' makes the app content go UNDER the clock/battery
    statusBarStyle: "black-translucent", 
  },

  openGraph: {
    title: "Civic",
    description: "La plateforme électorale et académique de l'UEH : posts, élections et vie de campus.",
    url: "https://civicfdse.vercel.app",
    siteName: "Civic",
    images: [{ url: "/og-default.png", width: 1200, height: 630 }],
    locale: "fr_FR",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${sans.variable} ${dmMono.variable}`}>
      <body>
        <ThemeProvider>
          <ProfileProvider>
            <LangProvider>
              <ServiceWorkerLoader />
              <InstallPrompt />
              {children}
            </LangProvider>
          </ProfileProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}