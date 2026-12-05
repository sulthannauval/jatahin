import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/brand";
import { buttonClass } from "@/components/ui";

/**
 * A whole-screen message for when a page can't be shown: the 404 and the error pages. Logo, a code or short word,
 * one sentence, and one way out. Works inside the app frame or on its own.
 */
export function StatusPage({ code, title, sub, action }: { code: string; title: string; sub: string; action?: ReactNode }) {
  return (
    <div className="grid min-h-[70dvh] place-items-center px-5 py-12 text-center">
      <div className="w-full max-w-sm">
        <div className="inline-flex items-center gap-2 text-[15px] font-semibold">
          <Mark className="size-6" />
          Jatahin!
        </div>
        <p className="num mt-8 text-[44px] leading-none font-bold tracking-[-0.03em]">{code}</p>
        <h1 className="mt-3 text-lg font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-muted">{sub}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          {action ?? <Link href="/" className={buttonClass("primary", "lg")}>Kembali ke Beranda</Link>}
        </div>
      </div>
    </div>
  );
}
