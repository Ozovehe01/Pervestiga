import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import { Providers } from "@/components/app/providers";
import { APP_DESCRIPTION, APP_NAME } from "@/config/app";
import { BRAND } from "@/lib/ui/brand";
import "katex/dist/katex.min.css";
import "./globals.css";

const DESCRIPTION = "Write what you expect, run the code and keep what happened. On your own phone or computer, with or without a connection. For Android and Windows.";

// The picture a link shows is opengraph-image.png beside this file (npm run relief).
export const metadata: Metadata = {
  title: { default: `${APP_NAME} · ${APP_DESCRIPTION}`, template: `%s · ${APP_NAME}` },
  description: DESCRIPTION,
  applicationName: APP_NAME,
  openGraph: { siteName: APP_NAME, type: "website", locale: "en" },
  twitter: { card: "summary_large_image" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

// The type: Archivo, one family from a hairline to a slab, with a width axis: at ease for reading, wide
// and heavy for titles. JetBrains Mono for code. Served from this site (next/font), the same on every device.
const sans = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap", axes: ["wdth"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });
// Its lines, blocks, arrows and signs, which Google's cut leaves out: without them a phone draws a program's
// borders from another font, wider than the letters. From the family's own release (OFL 1.1), these signs only.
const signs = localFont({ src: "./fonts/jetbrains-mono-signs.woff2", variable: "--font-signs", display: "swap", preload: false, adjustFontFallback: false });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: BRAND.iron,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable} ${signs.variable}`} style={{ "--iron": BRAND.iron, "--frost": BRAND.frost } as React.CSSProperties}>
      <body className="min-h-dvh font-sans text-[15px] leading-normal antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
