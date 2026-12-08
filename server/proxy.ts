import { BlockList, isIP } from "node:net";
import type { IncomingMessage } from "node:http";

export type TrustedProxy = (address: string) => boolean;

export function compileTrustedProxies(cidrs: string): TrustedProxy {
  const networks = new BlockList();
  for (const entry of cidrs.split(",").map(value => value.trim()).filter(Boolean)) {
    const [address, prefix, extra] = entry.split("/");
    const family = isIP(address);
    const bits = prefix === undefined ? (family === 4 ? 32 : 128) : Number(prefix);
    if (!family || extra !== undefined || !Number.isInteger(bits) || bits <= 0 || bits > (family === 4 ? 32 : 128)) {
      throw new Error("TRUSTED_PROXY_CIDRS must contain explicit IP addresses or CIDRs with nonzero prefixes.");
    }
    networks.addSubnet(address, bits, family === 4 ? "ipv4" : "ipv6");
  }
  return address => {
    const family = isIP(address);
    return family !== 0 && networks.check(address, family === 4 ? "ipv4" : "ipv6");
  };
}

function normalizedAddress(address: string): string {
  if (address.startsWith("::ffff:") && isIP(address.slice(7)) === 4) return address.slice(7);
  return isIP(address) === 6 ? new URL(`http://[${address}]/`).hostname.slice(1, -1) : address;
}

export function clientAddress(request: IncomingMessage, trusted: TrustedProxy = () => false): string {
  let address = request.socket.remoteAddress || "unknown";
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string") {
    for (const hop of forwarded.split(",").reverse()) {
      if (!trusted(address)) break;
      const candidate = hop.trim();
      if (!isIP(candidate)) break;
      address = candidate;
    }
  }
  return normalizedAddress(address);
}

export function connectionProtocol(request: IncomingMessage, trusted: TrustedProxy = () => false): string {
  if (trusted(request.socket.remoteAddress || "")) {
    const forwarded = request.headers["x-forwarded-proto"];
    const protocol = typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "";
    if (protocol === "https" || protocol === "http") return protocol;
  }
  return "encrypted" in request.socket && request.socket.encrypted ? "https" : "http";
}
