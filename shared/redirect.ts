/**
 * Validates a post-login / post-account redirect target (`next` or `back`).
 * Allows relative paths (`/account`, `/apps`) and full http(s) URLs whose origin
 * is explicitly listed in `allowedOrigins`.
 */
export function resolveSafeNextUrl(
  raw: string | null | undefined,
  allowedOrigins: readonly string[],
  fallback = "/apps",
): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (trimmed === "") return fallback;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback;
    if (allowedOrigins.includes(parsed.origin)) return parsed.toString();
  } catch {
    return fallback;
  }
  return fallback;
}

export function isExternalRedirect(target: string): boolean {
  return target.startsWith("http://") || target.startsWith("https://");
}
