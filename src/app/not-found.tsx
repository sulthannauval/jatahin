import type { Metadata } from "next";
import { StatusPage } from "@/components/status-page";

export const metadata: Metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <main>
      <StatusPage code="404" title="Halaman tidak ditemukan" sub="Mungkin alamatnya salah ketik atau halamannya sudah dipindah." />
    </main>
  );
}
