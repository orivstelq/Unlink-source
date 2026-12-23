import type { Metadata } from "next";
import localFont from "next/font/local";
import { ThemeSync } from "@/components/theme";
import { THEME_BOOTSTRAP } from "@/lib/theme-policy";
import "./globals.css";

const plex = localFont({
  src: [
    { path: "./fonts/IBMPlexSans-Regular-Latin1.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexSans-Medium-Latin1.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBMPlexSans-SemiBold-Latin1.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-plex-sans", display: "swap", preload: true,
  fallback: ["Arial", "sans-serif"], adjustFontFallback: "Arial",
});

export const metadata: Metadata = {
  title: "Unlink", applicationName: "Unlink",
  description: "Conversations about work under public pseudonyms. Insider uses conversation-scoped aliases.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={plex.variable} suppressHydrationWarning>
    <body>
      {/* The parser sets the theme before visible content. Client navigation can replace this inert
          container without React trying to create a script element. ThemeSync handles later changes. */}
      <div hidden aria-hidden="true" dangerouslySetInnerHTML={{ __html: "<script>" + THEME_BOOTSTRAP + "</script>" }} />
      <ThemeSync />
      {children}
    </body>
  </html>;
}
