"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Dot } from "./ui";

/** `hint`: a small grey note on the right, such as a kantong's balance. */
export type PickerOption = { id: number; name: string; group?: string; hint?: string };
export type PickerSection = { title: string; options: PickerOption[] };

/**
 * A row in a grouped list that opens into a searchable list right below it (inline, so a sheet never clips it).
 * Keyboard: ↑/↓ to move, Enter to choose, Esc to close. `onCreate` adds a last row to make a new option from the search.
 * `error` outlines the row and says what is missing right under it; `id` lets the form move focus to the row.
 */
export function Picker({
  label,
  placeholder,
  sections,
  value,
  onChange,
  searchable = true,
  id,
  error,
  onCreate,
  createLabel = "Baru",
  onManage,
  manageLabel = "Atur",
}: {
  label: string;
  placeholder: string;
  sections: PickerSection[];
  value: number | null | undefined;
  onChange: (id: number) => void;
  searchable?: boolean;
  id?: string;
  error?: string | null;
  onCreate?: (query: string) => void;
  createLabel?: string;
  /** A way to the page where the options themselves are managed, beside `onCreate`. */
  onManage?: () => void;
  manageLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const errorId = `${listId}-error`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Set when the highlight should be scrolled into view (see the effect below).
  const scrollRef = useRef(false);

  const selected = useMemo(() => sections.flatMap((s) => s.options).find((o) => o.id === value), [sections, value]);

  // Filtered sections; an option shown in several sections only counts once for keyboard moves.
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sections
      .map((s) => ({ ...s, options: needle ? s.options.filter((o) => o.name.toLowerCase().includes(needle)) : s.options }))
      .filter((s) => s.options.length);
  }, [sections, q]);
  const { flat, optionMeta } = useMemo(() => {
    const out: { option: PickerOption; domId: string }[] = [];
    const meta = new Map<number, { idx: number; domId: string }>();
    for (const [si, s] of filtered.entries()) {
      for (const [oi, o] of s.options.entries()) {
        if (!meta.has(o.id)) {
          const domId = `${listId}-${si}-${oi}`;
          meta.set(o.id, { idx: out.length, domId });
          out.push({ option: o, domId });
        }
      }
    }
    return { flat: out, optionMeta: meta };
  }, [filtered, listId]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => (searchable ? searchRef.current : listRef.current)?.focus());
  }, [open, searchable]);

  const toggle = () => {
    if (!open) {
      // Start from a clear search with the current choice highlighted.
      setQ("");
      const all = sections.flatMap((sec) => sec.options);
      const seen = new Set<number>();
      const order = all.filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)));
      setActive(Math.max(0, order.findIndex((o) => o.id === value)));
      scrollRef.current = true;
    }
    setOpen((v) => !v);
  };

  // Scroll the highlight into view on opening and on arrow keys only. Hovering also moves it, and a category shown
  // twice (under "Sering digunakan" and its type) would otherwise yank the list to its first copy.
  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current = false;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (id: number) => {
    onChange(id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") scrollRef.current = true;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (flat[active]) choose(flat[active].option.id); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); triggerRef.current?.focus(); }
  };

  return (
    <div>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={listId}
        aria-describedby={error ? errorId : undefined}
        className={cn("flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 text-left", error && "rounded-2xl bg-[var(--pill-neg-bg)]/50 shadow-[inset_0_0_0_1.5px_var(--neg)]")}
      >
        <span className="w-20 shrink-0 text-[13px] text-muted">{label}</span>
        <span className={cn("flex min-w-0 flex-1 items-center gap-2 text-[15px]", selected ? "text-ink" : error ? "text-neg" : "text-muted/70")}>
          {selected?.group && <Dot group={selected.group} />}
          <span className="truncate">{selected?.name ?? placeholder}</span>
          {selected?.hint && <span className="num ml-auto shrink-0 text-[13px] text-muted">{selected.hint}</span>}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted transition-transform duration-200", open && "rotate-180")} strokeWidth={1.75} />
      </button>
      {error && <p id={errorId} className="px-4 pt-1.5 pb-2 text-[13px] text-neg">{error}</p>}

      {open && (
        <div className="mx-2 mb-2 overflow-hidden rounded-xl bg-elevated shadow-[0_0_0_1px_var(--border)]" onKeyDown={onKey}>
          {searchable && (
            <label className="flex h-10 items-center gap-2 border-b border-rule px-3">
              <Search className="size-4 text-muted" strokeWidth={1.75} />
              <input
                ref={searchRef}
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); }}
                placeholder={`Cari ${label.toLowerCase()}…`}
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={flat[active]?.domId}
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
              />
            </label>
          )}
          <div ref={listRef} id={listId} role="listbox" tabIndex={-1} aria-label={label} className="max-h-64 overflow-y-auto p-1 outline-none">
            {filtered.length === 0 && <p className="px-3 py-3 text-sm text-muted">Tidak ditemukan.</p>}
            {filtered.map((s, si) => (
              <div key={s.title} role="group" aria-label={s.title} className="pb-1">
                {sections.length > 1 && <p className="px-3 pt-2 pb-1 text-[11px] text-muted">{s.title}</p>}
                {s.options.map((o, oi) => {
                  const meta = optionMeta.get(o.id);
                  const idx = meta?.idx ?? -1;
                  const domId = `${listId}-${si}-${oi}`;
                  const isActive = idx === active;
                  const isSel = o.id === value;
                  return (
                    <div
                      key={`${s.title}-${o.id}`}
                      id={domId}
                      data-index={domId === meta?.domId ? idx : undefined}
                      role="option"
                      aria-selected={isSel}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => choose(o.id)}
                      className={cn("flex h-10 cursor-pointer items-center justify-between rounded-lg px-3 text-sm transition-colors", isActive ? "bg-field text-ink" : "text-ink-2")}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">{o.group && <Dot group={o.group} />}<span className="truncate">{o.name}</span></span>
                      <span className="flex shrink-0 items-center gap-2">
                        {o.hint && <span className="num text-xs text-muted">{o.hint}</span>}
                        {isSel && <Check className="size-4 text-ink" strokeWidth={2} />}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {(onCreate || onManage) && (
            <div className="flex border-t border-rule">
              {onCreate && (
                <button
                  type="button"
                  onClick={() => { setOpen(false); onCreate(q.trim()); }}
                  className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-4 text-left text-sm text-ink-2 transition-colors hover:bg-field hover:text-ink"
                >
                  <Plus className="size-4 shrink-0" strokeWidth={2} />
                  <span className="truncate">{q.trim() && !flat.some(({ option }) => option.name.toLowerCase() === q.trim().toLowerCase()) ? `Buat “${q.trim()}”` : createLabel}</span>
                </button>
              )}
              {onManage && (
                <button
                  type="button"
                  onClick={() => { setOpen(false); onManage(); }}
                  className="flex h-11 shrink-0 cursor-pointer items-center gap-1 border-l border-rule px-4 text-sm text-ink-2 transition-colors hover:bg-field hover:text-ink"
                >
                  {manageLabel} <ChevronRight className="size-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
