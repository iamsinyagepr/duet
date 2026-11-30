/**
 * Whether a sign-in token may be sent to `url` (REPORT.md S10): only over
 * HTTPS, or to this computer during development. A plain-http address — a
 * tenant whose URL was entered or changed wrongly — would carry the token in
 * the clear, so the request is refused instead of sent.
 */
export function credentialSafe(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === "https:") return true;
    return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]");
  } catch {
    return false;
  }
}
