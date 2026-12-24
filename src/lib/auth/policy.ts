// Shared rules for new passwords and email addresses (client and server).
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 200;

export function passwordProblem(next: string, repeat: string): string | null {
  if (next.length < MIN_PASSWORD) return `Password minimal ${MIN_PASSWORD} karakter.`;
  if (next.length > MAX_PASSWORD) return `Password maksimal ${MAX_PASSWORD} karakter.`;
  if (next !== repeat) return "Ulangan password tidak sama.";
  return null;
}

export function normalizeEmail(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  return s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/**
 * A same-site path to go to after signing in, or "/". Parsed the way a browser would, so tricks like "/\t/evil.com"
 * (tabs are stripped) or "/.//evil.com" (dot segments collapse to "//evil.com") can't point at another site.
 */
export function safeNext(v: unknown): string {
  const s = typeof v === "string" ? v : "";
  if (!s.startsWith("/") || s.length > 2000 || /[\u0000-\u001f\u007f\\]/.test(s)) return "/";
  let url: URL;
  try {
    url = new URL(s, "http://n");
  } catch {
    return "/";
  }
  const path = url.pathname + url.search + url.hash;
  return url.origin === "http://n" && path.startsWith("/") && !path.startsWith("//") ? path : "/";
}
