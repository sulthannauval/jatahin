"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronDown, ChevronRight, Loader2, Search, X } from "lucide-react";
import { inputClass } from "@/components/ui";
import { cn } from "@/lib/cn";

type Cat = { id: number; name: string; kind: "income" | "expense" };

export const TYPES = [
  { key: "", label: "Semua" },
  { key: "keluar", label: "Keluar" },
  { key: "masuk", label: "Masuk" },
  { key: "pindah", label: "Pindah" },
] as const;

/** Search, then one row of chips: the kind of entry, and a category menu styled as a chip. */
export function TxFilters({ categories }: { categories: Cat[] }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [pending, start] = useTransition();
  const [menu, setMenu] = useState(false);
  // On wider screens the menu sits under the chip; on a phone it spans the width.
  const [menuLeft, setMenuLeft] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const type = params.get("t") ?? "";
  const cat = params.get("c") ?? "";

  const push = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    start(() => router.replace(`${path}?${next}`, { scroll: false }));
  };

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const t = setTimeout(() => push({ q: q.trim() }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const chip = (on: boolean) => cn(
    "flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3.5 text-[13px] transition-colors",
    on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink-2 hover:bg-raised hover:text-ink",
  );
  // Moves have no category, so picking one leaves "Pindah" and picking "Pindah" clears the category.
  const shown = categories.filter((c) => (type === "masuk" ? c.kind === "income" : type === "keluar" ? c.kind === "expense" : true));

  return (
    <div ref={wrapRef} className="relative" style={{ "--menu-left": `${menuLeft}px` } as React.CSSProperties}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari catatan, misalnya “kopi”" className={cn(inputClass, "rounded-2xl border-line bg-surface pr-9 pl-10")} aria-label="Cari" />
        {pending ? (
          <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted" />
        ) : q ? (
          <button onClick={() => setQ("")} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted hover:text-ink" aria-label="Hapus pencarian">
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="no-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Jenis">
        {TYPES.map((t) => (
          <button key={t.key} type="button" aria-pressed={type === t.key} onClick={() => push({ t: t.key, ...(t.key === "pindah" ? { c: "" } : {}) })} className={chip(type === t.key)}>
            {t.label}
          </button>
        ))}
        {type !== "pindah" && (
          <button
            type="button"
            onClick={(e) => {
              const chipBox = e.currentTarget.getBoundingClientRect();
              const box = wrapRef.current!.getBoundingClientRect();
              setMenuLeft(Math.max(0, Math.min(chipBox.left - box.left, box.width - 288)));
              setMenu((v) => !v);
            }}
            id="cat-chip" aria-expanded={menu} aria-controls="cat-menu" aria-haspopup="listbox" className={cn(chip(!!cat), "pr-2.5")}>
            <span className="max-w-40 truncate">{cat ? categories.find((c) => String(c.id) === cat)?.name ?? "Kategori" : "Kategori"}</span>
            <ChevronDown className={cn("size-3.5 transition-transform", menu && "rotate-180")} strokeWidth={2} />
          </button>
        )}
      </div>
      {menu && type !== "pindah" && (
        <CategoryMenu
          categories={shown}
          value={cat}
          onPick={(v) => { setMenu(false); push({ c: v }); }}
          onClose={() => setMenu(false)}
        />
      )}
    </div>
  );
}

/**
 * The category filter as a list (not a native select), so it can end with "Atur kategori": the categories are
 * managed from where they are filtered. Keyboard: type to search, ↑/↓ to move, Enter to choose, Esc to close back to
 * the chip; Tab past the menu closes it too.
 */
function CategoryMenu({ categories, value, onPick, onClose }: { categories: Cat[]; value: string; onPick: (v: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const found = needle ? categories.filter((c) => c.name.toLowerCase().includes(needle)) : categories;
  // Every choosable row in screen order: "Semua kategori" (when not searching), then spending, then income.
  const groups = (["expense", "income"] as const).map((k) => ({ k, list: found.filter((c) => c.kind === k) }));
  const order = [...(needle ? [] : [""]), ...groups.flatMap((g) => g.list.map((c) => String(c.id)))];
  const [active, setActive] = useState(() => Math.max(0, order.indexOf(value)));
  const at = Math.min(active, order.length - 1);
  const optId = (v: string) => `cat-opt-${v || "semua"}`;

  const back = () => { onClose(); document.getElementById("cat-chip")?.focus(); };
  useEffect(() => {
    // The chip toggles it itself; any other tap outside closes it.
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !t.closest?.('[aria-controls="cat-menu"]')) onClose();
    };
    // Next tick, so the tap that opened it doesn't close it.
    const t = setTimeout(() => document.addEventListener("pointerdown", away));
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", away); };
  }, [onClose]);
  const current = order[at];
  useEffect(() => {
    if (current !== undefined) document.getElementById(optId(current))?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(order.length - 1, at + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(0, at - 1)); }
    else if (e.key === "Home" && !q) { e.preventDefault(); setActive(0); }
    else if (e.key === "End" && !q) { e.preventDefault(); setActive(order.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (order[at] !== undefined) onPick(order[at]); }
  };
  const row = (v: string) => cn(
    "flex h-10 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-left text-sm transition-colors",
    order[at] === v ? "bg-field text-ink" : value === v ? "text-ink" : "text-ink-2",
  );
  const option = (v: string, label: string) => (
    <div key={v} id={optId(v)} role="option" aria-selected={value === v} onMouseEnter={() => setActive(order.indexOf(v))} onClick={() => onPick(v)} className={row(v)}>
      <span className="truncate">{label}</span>
      {value === v && <Check className="size-4 shrink-0" strokeWidth={2} />}
    </div>
  );

  return (
    <div
      ref={ref}
      id="cat-menu"
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); back(); } }}
      // Focus leaving the menu for anything but the chip (Tab, Shift+Tab) closes it.
      onBlur={(e) => { const to = e.relatedTarget as Element | null; if (to && !ref.current?.contains(to) && to.id !== "cat-chip") onClose(); }}
      className="absolute top-full left-0 z-30 mt-2 w-full overflow-hidden rounded-2xl bg-elevated shadow-[0_12px_32px_rgb(0_0_0/0.14),0_0_0_1px_var(--border)] sm:left-[var(--menu-left)] sm:w-72"
    >
      <label className="flex h-11 items-center gap-2 border-b border-rule px-3">
        <Search className="size-4 text-muted" strokeWidth={1.75} />
        <span className="sr-only">Cari kategori</span>
        <input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          onKeyDown={onKey}
          placeholder="Cari kategori…"
          role="combobox"
          aria-expanded
          aria-controls="cat-list"
          aria-autocomplete="list"
          aria-activedescendant={order[at] !== undefined ? optId(order[at]) : undefined}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
        />
      </label>
      <div id="cat-list" role="listbox" aria-label="Kategori" className="max-h-72 overflow-y-auto p-1">
        {!needle && option("", "Semua kategori")}
        {groups.map(({ k, list }) =>
          list.length ? (
            <div key={k} role="group" aria-label={k === "expense" ? "Pengeluaran" : "Pemasukan"}>
              <p aria-hidden className="px-3 pt-2 pb-1 text-[11px] text-muted">{k === "expense" ? "Pengeluaran" : "Pemasukan"}</p>
              {list.map((c) => option(String(c.id), c.name))}
            </div>
          ) : null,
        )}
        {found.length === 0 && <p className="px-3 py-3 text-sm text-muted">Tidak ditemukan.</p>}
      </div>
      <Link href="/transaksi/kategori" className="flex h-11 items-center justify-between border-t border-rule px-4 text-sm text-ink-2 transition-colors hover:bg-field hover:text-ink">
        Atur kategori <ChevronRight className="size-4" strokeWidth={1.75} />
      </Link>
    </div>
  );
}
