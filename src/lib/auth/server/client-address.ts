// The caller's address, only from a header a trusted proxy sets. Without that setting any
// header would be the caller's own claim, so none is read.
type HeaderSource = { get(name: string): string | null };
type Env = Record<string, string | undefined>;

export function clientAddress(headers: HeaderSource, env: Env = process.env): string | null {
  const name = env.AUTH_TRUSTED_PROXY_HEADER?.trim();
  if (!name) return null;
  const first = (headers.get(name) ?? "").split(",")[0].trim();
  return first === "" ? null : first;
}
