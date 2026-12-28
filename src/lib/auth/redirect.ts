/**
 * Aceita somente caminhos internos para redirecionamento pós-login,
 * evitando open redirect ("//evil.com", "/\evil.com", "https://evil.com").
 */
export function safeNextPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(value)) return fallback;
  return value;
}
