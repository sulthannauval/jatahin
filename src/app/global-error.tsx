"use client";

import { useEffect } from "react";
import "./globals.css";
import { StatusPage } from "@/components/status-page";
import { buttonClass } from "@/components/ui";

// This page replaces the root layout, so it sets the saved theme itself (the same "mf-theme" key the layout reads).
const THEME_SCRIPT = `try{if(localStorage.getItem("mf-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

/** The last resort, when the root layout itself fails. Its own document, without the app's fonts. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="id" data-theme="light" suppressHydrationWarning>
      <head>
        <title>Terjadi kesalahan · Jatahin!</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans antialiased">
        <main>
          <StatusPage
            code="Ups"
            title="Terjadi kesalahan"
            sub="Aplikasi gagal dimuat. Data Anda tidak berubah."
            action={<button type="button" onClick={() => retry()} className={buttonClass("primary", "lg")}>Coba lagi</button>}
          />
        </main>
      </body>
    </html>
  );
}
