import { isIP } from "node:net";

type ClientRequest = { ip?: string; headers: Record<string, string | string[] | undefined> };

let hops: number | undefined;

/** TRUST_PROXY_HOPS: how many proxies (the Next.js server, a load balancer…) sit in front. */
export function trustedProxyHops() {
  if (hops === undefined) {
    const value = Number(process.env.TRUST_PROXY_HOPS ?? "0");
    if (!Number.isInteger(value) || value < 0 || value > 5) {
      throw new Error("TRUST_PROXY_HOPS must be a whole number from 0 to 5.");
    }
    hops = value;
  }
  return hops;
}

/**
 * The address of the person making the request, for rate limits. Behind proxies, each proxy
 * appends the address it saw to X-Forwarded-For, so the entry `hops` from the end is the
 * client; entries before it may be made up by the client.
 */
export function clientIp(request: ClientRequest) {
  const count = trustedProxyHops();
  let ip = request.ip ?? null;
  if (count > 0) {
    const header = request.headers["x-forwarded-for"];
    const entries = (Array.isArray(header) ? header.join(",") : (header ?? ""))
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    ip = entries.length >= count ? entries[entries.length - count] : ip;
  }
  ip = ip?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "") ?? null;
  return ip && isIP(ip) ? ip : null;
}
