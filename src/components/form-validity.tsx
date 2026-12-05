"use client";

import { useEffect } from "react";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What the browser's check would say, in Indonesian. Empty when the field is fine or only fails a custom rule. */
function message(el: Field): string {
  const v = el.validity;
  if (v.valueMissing) return el instanceof HTMLSelectElement ? "Pilih salah satu dulu." : el.type === "checkbox" ? "Centang dulu untuk lanjut." : "Kolom ini perlu diisi.";
  if (v.typeMismatch) return el.type === "email" ? "Tulis alamat email yang benar, misalnya nama@contoh.com." : "Isiannya belum sesuai.";
  if (v.tooShort) return `Minimal ${el instanceof HTMLSelectElement ? 0 : el.minLength} karakter.`;
  if (v.rangeUnderflow) return `Paling kecil ${(el as HTMLInputElement).min}.`;
  if (v.rangeOverflow) return `Paling besar ${(el as HTMLInputElement).max}.`;
  if (v.patternMismatch || v.badInput || v.stepMismatch) return "Isiannya belum sesuai.";
  return "";
}

/**
 * The browser's "Please fill out this field." bubbles follow the browser's language, not the page's. This swaps their
 * text for Indonesian across every form, and clears it as soon as the field changes so the next check starts fresh.
 */
export function FormValidity() {
  useEffect(() => {
    const isField = (t: EventTarget | null): t is Field =>
      t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
    const onInvalid = (e: Event) => {
      if (!isField(e.target)) return;
      const text = message(e.target);
      if (text) e.target.setCustomValidity(text);
    };
    const onChange = (e: Event) => {
      if (isField(e.target)) e.target.setCustomValidity("");
    };
    // A value set by code fires no input event, so every send starts the form from a clean check.
    const reset = (form: HTMLFormElement | null | undefined) => {
      for (const el of Array.from(form?.elements ?? [])) if (isField(el)) el.setCustomValidity("");
    };
    const onClick = (e: Event) => {
      const b = (e.target as Element | null)?.closest?.("button, input[type=submit]");
      if (b instanceof HTMLButtonElement ? b.type === "submit" : b instanceof HTMLInputElement) reset((b as HTMLButtonElement | HTMLInputElement).form);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) reset(e.target.form);
    };
    const on = [["invalid", onInvalid], ["input", onChange], ["change", onChange], ["click", onClick], ["keydown", onKey]] as const;
    for (const [t, f] of on) document.addEventListener(t, f as EventListener, true);
    return () => {
      for (const [t, f] of on) document.removeEventListener(t, f as EventListener, true);
    };
  }, []);
  return null;
}
