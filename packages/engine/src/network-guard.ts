import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4Octets(address: string) {
  const octets = address.split(".").map(Number);
  return octets.length === 4 &&
    octets.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? (octets as [number, number, number, number])
    : null;
}

function isPrivateIpv4(address: string) {
  const octets = ipv4Octets(address);
  if (!octets) return true;
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function expandIpv6(address: string) {
  const [head = "", tail] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : 8 - headGroups.length - tailGroups.length;
  return [...headGroups, ...Array<string>(Math.max(0, missing)).fill("0"), ...tailGroups].map(
    (group) => parseInt(group || "0", 16),
  );
}

function isPrivateIpv6(raw: string) {
  let address = raw.toLowerCase().split("%")[0]!;
  const embedded = address.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (embedded) {
    const octets = ipv4Octets(embedded[2]!);
    if (!octets) return true;
    address = `${embedded[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const groups = expandIpv6(address);
  if (groups.length !== 8 || groups.some((group) => Number.isNaN(group))) return true;
  const first = groups[0]!;
  const leadingZeros = groups.slice(0, 5).every((group) => group === 0);
  const translated =
    groups.slice(0, 4).every((group) => group === 0) && groups[4] === 0xffff && groups[5] === 0;
  const mapped =
    (leadingZeros && (groups[5] === 0xffff || groups[5] === 0)) ||
    translated ||
    (first === 0x64 && groups[1] === 0xff9b);
  if (mapped) {
    const high = groups[6]!;
    const low = groups[7]!;
    return isPrivateIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`);
  }
  if (first === 0x2002) {
    const high = groups[1]!;
    const low = groups[2]!;
    return isPrivateIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`);
  }
  return (
    (first === 0x2001 && groups[1] === 0) ||
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    (first & 0xffc0) === 0xfec0 ||
    (first & 0xff00) === 0xff00
  );
}

export function isPrivateAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export async function assertPublicUrl(url: URL, allowPrivateNetwork: boolean) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Only http and https URLs can be requested, not ${url.protocol}`);
  }
  if (allowPrivateNetwork) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const blocked = `Requests to ${url.hostname} are blocked because it is a private or local address.`;
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new Error(blocked);
    return;
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error(blocked);
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new Error(`Could not find the address of ${url.hostname}.`);
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error(blocked);
  }
}

export async function resolveAllowedAddress(host: string, allowPrivateNetwork: boolean) {
  const blocked = `The connection to ${host} was blocked because it is a private or local address.`;
  if (isIP(host)) {
    if (!allowPrivateNetwork && isPrivateAddress(host)) throw new Error(blocked);
    return { address: host, family: isIP(host) };
  }
  if (
    !allowPrivateNetwork &&
    (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal"))
  ) {
    throw new Error(blocked);
  }
  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new Error(`Could not find the address of ${host}.`);
  }
  const first = addresses.find((entry) => entry.family === 4) ?? addresses[0];
  if (!first) throw new Error(`Could not find the address of ${host}.`);
  if (!allowPrivateNetwork && addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error(blocked);
  }
  return first;
}
