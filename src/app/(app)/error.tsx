"use client";

import { useEffect } from "react";
import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { StatusPage } from "@/components/status-page";

/** A page in the app failed to load. The frame stays, so the menu still works; "Coba lagi" fetches the page again. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <StatusPage
      code="Ups"
      title="Terjadi kesalahan"
      sub="Halaman ini gagal dimuat. Data Anda tidak berubah."
      action={
        <>
          <button type="button" onClick={() => retry()} className={buttonClass("primary", "lg")}>Coba lagi</button>
          <Link href="/" className={buttonClass("secondary", "lg")}>Ke Beranda</Link>
        </>
      }
    />
  );
}
