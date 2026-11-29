// The caller's address, only from a header a trusted proxy appends to. Without that setting any
// header would be the caller's own claim, so none is read. A client controls the LEFT of an
// appended list (it can send its own value first); the proxy adds the true peer on the RIGHT, so
// the entry counted from the right is the one to trust. AUTH_TRUSTED_PROXY_HOPS is how many
// trusted proxies append (1 = the rightmost entry).
import { isIP } from "node:net";

type HeaderSource = { get(name: string): string | null };
type Env = Record<string, string | undefined>;

function hopsFrom(env: Env): number {
  const raw = env.AUTH_TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const hops = Number.parseInt(raw, 10);
  return Number.isSafeInteger(hops) && hops >= 1 ? hops : 1;
}

export function clientAddress(headers: HeaderSource, env: Env = process.env): string | null {
  const name = env.AUTH_TRUSTED_PROXY_HEADER?.trim();
  if (!name) return null;
  const entries = (headers.get(name) ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  const hops = hopsFrom(env);
  if (entries.length < hops) return null;
  let address = entries[entries.length - hops];
  if (address.startsWith("[") && address.endsWith("]")) address = address.slice(1, -1);
  const version = isIP(address);
  if (version === 0) return null;
  return version === 6 ? address.toLowerCase() : address;
}
