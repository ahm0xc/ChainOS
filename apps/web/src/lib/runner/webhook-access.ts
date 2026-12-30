import {
  constants,
  createHash,
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify,
} from "node:crypto";
import type { Hmac, KeyObject } from "node:crypto";
import { BlockList, isIP } from "node:net";

import type { JsonValue } from "@repo/engine/graph";
import { secretNameOf } from "@repo/engine/plugins";
import type { WebhookAuth } from "@repo/engine/plugins";

type HmacAuth = Extract<WebhookAuth, { type: "hmac" }>;
type JwtAuth = Extract<WebhookAuth, { type: "jwt" }>;

export type AuthCheck = { ok: false } | { ok: true; claims?: JsonValue };

const refused: AuthCheck = { ok: false };
const maxTokenLength = 8192;

// Both sides are hashed first, so the comparison takes the same time whatever their lengths are.
function sameText(given: string, expected: string) {
  return timingSafeEqual(
    createHash("sha256").update(given).digest(),
    createHash("sha256").update(expected).digest(),
  );
}

function sameBytes(given: Buffer, expected: Buffer) {
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function secretNamesOf(auth: WebhookAuth) {
  const references =
    auth.type === "basic"
      ? [auth.username, auth.password]
      : auth.type === "header"
        ? [auth.value]
        : auth.type === "jwt"
          ? [auth.key]
          : auth.type === "hmac"
            ? [auth.secret]
            : [];
  return references.flatMap((reference) => secretNameOf(reference) ?? []);
}

function secretOf(reference: string, secrets: Record<string, string>) {
  const name = secretNameOf(reference);
  return (name ? secrets[name] : undefined) || null;
}

function checkBasic(
  request: Request,
  auth: Extract<WebhookAuth, { type: "basic" }>,
  secrets: Record<string, string>,
): AuthCheck {
  const username = secretNameOf(auth.username)
    ? secretOf(auth.username, secrets)
    : auth.username || null;
  const password = secretOf(auth.password, secrets);
  const [scheme = "", encoded = ""] = (request.headers.get("authorization") ?? "").split(" ");
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const split = decoded.indexOf(":");
  const givenUsername = split === -1 ? "" : decoded.slice(0, split);
  const givenPassword = split === -1 ? "" : decoded.slice(split + 1);
  const isUsername = sameText(givenUsername, username ?? "");
  const isPassword = sameText(givenPassword, password ?? "");
  const isComplete = scheme.toLowerCase() === "basic" && split !== -1 && Boolean(username);
  return isUsername && isPassword && isComplete && password ? { ok: true } : refused;
}

function jsonOf(segment: string): JsonValue | undefined {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as JsonValue;
  } catch {
    return undefined;
  }
}

function recordOf(value: JsonValue | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function publicKeyOf(pem: string, family: string): KeyObject | null {
  try {
    const key = createPublicKey(pem);
    const kind = key.asymmetricKeyType;
    const fits = family === "ES" ? kind === "ec" : kind === "rsa" || kind === "rsa-pss";
    return fits ? key : null;
  } catch {
    return null;
  }
}

function isSigned(algorithm: string, key: string, content: string, signature: Buffer) {
  const family = algorithm.slice(0, 2);
  const hash = `sha${algorithm.slice(2)}`;
  if (family === "HS") {
    return sameBytes(signature, createHmac(hash, key).update(content).digest());
  }
  const publicKey = publicKeyOf(key, family);
  if (!publicKey) return false;
  try {
    return verify(
      hash,
      Buffer.from(content),
      family === "PS"
        ? {
            key: publicKey,
            padding: constants.RSA_PKCS1_PSS_PADDING,
            saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
          }
        : family === "ES"
          ? { key: publicKey, dsaEncoding: "ieee-p1363" }
          : publicKey,
      signature,
    );
  } catch {
    return false;
  }
}

function hasAudience(claim: JsonValue | undefined, audience: string) {
  return Array.isArray(claim) ? claim.includes(audience) : claim === audience;
}

// The algorithm is the one chosen in the trigger, never the one the token names, so a token cannot
// pick a weaker check for itself.
export function verifyJwt(token: string, auth: JwtAuth, key: string, now = Date.now()): AuthCheck {
  if (token.length > maxTokenLength) return refused;
  const segments = token.split(".");
  if (segments.length !== 3) return refused;
  const [head = "", body = "", signature = ""] = segments;
  const header = recordOf(jsonOf(head));
  if (!header || header.alg !== auth.algorithm || header.crit !== undefined) return refused;
  if (!isSigned(auth.algorithm, key, `${head}.${body}`, Buffer.from(signature, "base64url"))) {
    return refused;
  }
  const claims = recordOf(jsonOf(body));
  if (!claims) return refused;
  const seconds = now / 1000;
  if (claims.exp !== undefined && !(typeof claims.exp === "number" && seconds < claims.exp)) {
    return refused;
  }
  if (claims.nbf !== undefined && !(typeof claims.nbf === "number" && seconds >= claims.nbf)) {
    return refused;
  }
  if (auth.issuer && claims.iss !== auth.issuer) return refused;
  if (auth.audience && !hasAudience(claims.aud, auth.audience)) return refused;
  return { ok: true, claims };
}

function checkJwt(request: Request, auth: JwtAuth, secrets: Record<string, string>): AuthCheck {
  const key = secretOf(auth.key, secrets);
  const [scheme = "", token = ""] = (request.headers.get("authorization") ?? "").split(" ");
  if (!key || scheme.toLowerCase() !== "bearer" || !token) return refused;
  return verifyJwt(token, auth, key);
}

// A signature is checked once the whole body has been read, so this covers every other kind.
export function checkCaller(
  request: Request,
  auth: WebhookAuth,
  secrets: Record<string, string>,
): AuthCheck {
  if (auth.type === "basic") return checkBasic(request, auth, secrets);
  if (auth.type === "jwt") return checkJwt(request, auth, secrets);
  if (auth.type === "header") {
    const expected = secretOf(auth.value, secrets);
    const isSame = sameText(request.headers.get(auth.name) ?? "", expected ?? "");
    return isSame && expected ? { ok: true } : refused;
  }
  return { ok: true };
}

export function signerOf(auth: HmacAuth, secrets: Record<string, string>): Hmac | null {
  const secret = secretOf(auth.secret, secrets);
  return secret ? createHmac(auth.algorithm, secret) : null;
}

export function isSignedBy(request: Request, auth: HmacAuth, signer: Hmac) {
  const expected = signer.digest();
  const given = (request.headers.get(auth.header) ?? "").trim();
  if (!given.startsWith(auth.prefix)) return false;
  return sameBytes(Buffer.from(given.slice(auth.prefix.length), auth.encoding), expected);
}

export function signedStream(body: ReadableStream<Uint8Array>, signer: Hmac) {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      signer.update(value);
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

function plainAddressOf(address: string) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address.trim());
  return mapped?.[1] ?? address.trim();
}

// Each proxy adds the address it was called from to the end of X-Forwarded-For, and a caller can put
// anything before that. With no proxy count set the header is not read at all, because a caller who
// could name their own address would walk straight through an allowlist.
export function callerIpOf(
  request: Request,
  trustedProxies: number | undefined,
  remoteAddress: string | undefined,
) {
  const forwarded = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  const known = trustedProxies ? forwarded.at(-trustedProxies) : undefined;
  return plainAddressOf(known || remoteAddress || "");
}

export function isAllowedIp(address: string, allowed: string[]) {
  const family = isIP(address);
  if (family === 0) return false;
  const list = new BlockList();
  for (const entry of allowed) {
    const [range = "", prefix, ...rest] = entry.split("/");
    // An empty prefix would be read as 0, which is a range that holds every address.
    if (rest.length > 0 || (prefix !== undefined && !/^\d+$/.test(prefix))) continue;
    const kind = isIP(range) === 6 ? "ipv6" : "ipv4";
    try {
      if (prefix === undefined) list.addAddress(range, kind);
      else list.addSubnet(range, Number(prefix), kind);
    } catch {
      continue;
    }
  }
  return list.check(address, family === 6 ? "ipv6" : "ipv4");
}

const botPattern =
  /bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|skypeuripreview|embedly|quora link|pinterest|vkshare|w3c_validator|redditbot|applebot|flipboard|tumblr|bitlybot|nuzzel|outbrain|google-safety|headlesschrome|lighthouse|pingdom|uptimerobot|statuscake/i;

export function isBot(request: Request) {
  return botPattern.test(request.headers.get("user-agent") ?? "");
}

export function corsHeadersOf(request: Request, allowedOrigins: string[]): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || allowedOrigins.length === 0) return {};
  if (allowedOrigins.includes("*")) return { "Access-Control-Allow-Origin": "*" };
  const isAllowed = allowedOrigins.some(
    (allowed) => allowed.toLowerCase() === origin.toLowerCase(),
  );
  return isAllowed ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : { Vary: "Origin" };
}

export function preflightHeadersOf(request: Request, methods: string[]): Record<string, string> {
  const asked = request.headers.get("access-control-request-headers");
  return {
    "Access-Control-Allow-Methods": methods.join(", "),
    "Access-Control-Max-Age": "600",
    ...(asked ? { "Access-Control-Allow-Headers": asked } : {}),
  };
}
