import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Suspense, type ReactNode } from "react";
import { AccountLink } from "@/components/shell/account-link";
import { Footer } from "@/components/shell/footer";
import { Header } from "@/components/shell/header";
import { preferenceScript } from "@/components/shell/preference-script";
import { SECTORS, UNIVERSE } from "@/lib/market/universe";
import { SITE_NAME } from "@/lib/site";
import { accountsEnabled } from "@/lib/supabase/config";
import "./globals.css";

const archivo = localFont({
  src: "../fonts/archivo.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

/** Archivo keeps ₹ in a separate file, so only that one glyph is shipped. */
const rupee = localFont({
  src: "../fonts/archivo-rupee.woff2",
  variable: "--font-rupee",
  weight: "100 900",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    { prop: "font-stretch", value: "62% 125%" },
    { prop: "unicode-range", value: "U+20B9" },
  ],
});

export const metadata: Metadata = {
  title: { default: `${SITE_NAME}: the Indian market as 3D terrain`, template: `%s | ${SITE_NAME}` },
  description:
    "Explore NSE stocks as an interactive 3D landscape: time across, stocks in depth, price moves as height. Free and for research only.",
};

export const viewport: Viewport = {
  themeColor: [{ color: "#0b1422" }],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The list of stocks is fixed, so the header needs no prices to search or to offer the sectors.
  const searchable = UNIVERSE.map(({ symbol, name, sector }) => ({ symbol, name, sector }));
  const sectors = SECTORS.map(({ id, name }) => ({ id, name }));
  return (
    <html
      lang="en-IN"
      data-theme="dark"
      className={`${archivo.variable} ${rupee.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferenceScript }} />
      </head>
      <body className="flex flex-col">
        <a
          href="#content"
          className="fixed top-2 left-2 z-[70] -translate-y-20 rounded-control bg-accent px-4 py-2 text-accent-ink focus:translate-y-0"
        >
          Skip to content
        </a>
        <Header
          stocks={searchable}
          sectors={sectors}
          account={
            accountsEnabled && (
              <Suspense fallback={<span aria-hidden className="size-10 shrink-0" />}>
                <AccountLink />
              </Suspense>
            )
          }
        />
        {children}
        <Footer />
      </body>
    </html>
  );
}
