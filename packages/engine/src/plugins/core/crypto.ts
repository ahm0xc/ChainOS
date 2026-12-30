import { resolveTemplate, textOf } from "../../expressions.ts";
import type { ActionDefinition } from "../contract.ts";
import { isFileValue } from "../files.ts";
import { coreOutputs } from "./outputs.ts";
import { done, resolveText } from "./resolve.ts";
import { coreConfigSchemas } from "./schemas.ts";
import type { hashAlgorithms } from "./schemas.ts";

type HashAlgorithm = (typeof hashAlgorithms)[number];

const subtleNames: Record<Exclude<HashAlgorithm, "md5">, string> = {
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha384: "SHA-384",
  sha512: "SHA-512",
};

const md5Shifts = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
  10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const md5Constants = Array.from({ length: 64 }, (_, index) =>
  Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32),
);

// WebCrypto has no MD5, which old APIs and Gravatar still ask for.
export function md5(input: Uint8Array) {
  const length = (((input.length + 8) >>> 6) + 1) << 6;
  const padded = new Uint8Array(length);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(length - 8, (input.length << 3) >>> 0, true);
  view.setUint32(length - 4, Math.floor(input.length / 2 ** 29), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  for (let offset = 0; offset < length; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let index = 0; index < 64; index++) {
      let mixed: number;
      let word: number;
      if (index < 16) {
        mixed = (b & c) | (~b & d);
        word = index;
      } else if (index < 32) {
        mixed = (d & b) | (~d & c);
        word = (5 * index + 1) % 16;
      } else if (index < 48) {
        mixed = b ^ c ^ d;
        word = (3 * index + 5) % 16;
      } else {
        mixed = c ^ (b | ~d);
        word = (7 * index) % 16;
      }
      const sum = (a + mixed + md5Constants[index]! + view.getUint32(offset + word * 4, true)) | 0;
      const shift = md5Shifts[index]!;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  const digest = new Uint8Array(16);
  const output = new DataView(digest.buffer);
  [a0, b0, c0, d0].forEach((word, index) => output.setUint32(index * 4, word >>> 0, true));
  return digest;
}

function joined(first: Uint8Array, second: Uint8Array) {
  const bytes = new Uint8Array(first.length + second.length);
  bytes.set(first);
  bytes.set(second, first.length);
  return bytes;
}

function md5Hmac(key: Uint8Array, message: Uint8Array) {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? md5(key) : key);
  const inner = block.map((byte) => byte ^ 0x36);
  const outer = block.map((byte) => byte ^ 0x5c);
  return md5(joined(outer, md5(joined(inner, message))));
}

export async function hashOf(algorithm: HashAlgorithm, bytes: Uint8Array) {
  if (algorithm === "md5") return md5(bytes);
  return new Uint8Array(await crypto.subtle.digest(subtleNames[algorithm], new Uint8Array(bytes)));
}

export async function hmacOf(algorithm: HashAlgorithm, key: Uint8Array, bytes: Uint8Array) {
  if (algorithm === "md5") return md5Hmac(key, bytes);
  const imported = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(key),
    { name: "HMAC", hash: subtleNames[algorithm] },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, new Uint8Array(bytes)));
}

export function encoded(bytes: Uint8Array, encoding: "hex" | "base64") {
  if (encoding === "hex") {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

// Bytes of 248 and above are thrown away so every character is equally likely.
function randomText(length: number) {
  let text = "";
  while (text.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < 248 && text.length < length) text += alphabet[byte % alphabet.length];
    }
  }
  return text;
}

export const cryptoAction: ActionDefinition<typeof coreConfigSchemas.crypto> = {
  label: "Crypto",
  description: "Hash a value, sign it with a secret, or make a random value.",
  category: "data",
  keyPrefix: "crypto",
  icon: "LockKey",
  templates: "raw",
  docs: {
    result:
      "Text. hash and hmac give the digest of value in hex or base64. random gives a UUID, random bytes in hex or base64, or random letters and digits; length counts bytes for hex and base64 and characters for alphanumeric.",
  },
  config: coreConfigSchemas.crypto,
  output: coreOutputs.crypto,
  fields: [
    {
      kind: "select",
      name: "operation",
      label: "Operation",
      options: [
        { value: "hash", label: "Hash" },
        { value: "hmac", label: "HMAC" },
        { value: "random", label: "Random value" },
      ],
    },
    {
      kind: "select",
      name: "algorithm",
      label: "Algorithm",
      options: [
        { value: "md5", label: "MD5" },
        { value: "sha1", label: "SHA-1" },
        { value: "sha256", label: "SHA-256" },
        { value: "sha384", label: "SHA-384" },
        { value: "sha512", label: "SHA-512" },
      ],
      showWhen: { field: "operation", equals: ["hash", "hmac"] },
    },
    {
      kind: "textarea",
      name: "value",
      label: "Value",
      rows: 3,
      placeholder: "{{ trigger.body.email }}",
      help: "The text to hash. A file works too.",
      showWhen: { field: "operation", equals: ["hash", "hmac"] },
    },
    {
      kind: "text",
      name: "secret",
      label: "Secret",
      placeholder: "{{ secrets.SIGNING_KEY }}",
      showWhen: { field: "operation", equals: ["hmac"] },
    },
    {
      kind: "select",
      name: "encoding",
      label: "Write the result as",
      options: [
        { value: "hex", label: "Hex" },
        { value: "base64", label: "Base64" },
      ],
      showWhen: { field: "operation", equals: ["hash", "hmac"] },
    },
    {
      kind: "select",
      name: "random",
      label: "Kind",
      options: [
        { value: "uuid", label: "UUID" },
        { value: "hex", label: "Hex" },
        { value: "base64", label: "Base64" },
        { value: "alphanumeric", label: "Letters and digits" },
      ],
      showWhen: { field: "operation", equals: ["random"] },
    },
    {
      kind: "text",
      name: "length",
      label: "Length",
      placeholder: "32",
      help: "The number of bytes for Hex and Base64, or of characters for Letters and digits. Not used for a UUID.",
      showWhen: { field: "operation", equals: ["random"] },
    },
  ],
  run: async ({ config, evaluate, files, limits, setInput }) => {
    if (config.operation === "random") {
      const length = Number((await resolveText(config.length, evaluate)).trim() || "NaN");
      setInput({ operation: "random", random: config.random });
      if (config.random === "uuid") return done(crypto.randomUUID());
      if (!Number.isInteger(length) || length < 1 || length > 1024) {
        throw new Error("Length must be a whole number from 1 to 1024.");
      }
      if (config.random === "alphanumeric") return done(randomText(length));
      return done(encoded(crypto.getRandomValues(new Uint8Array(length)), config.random));
    }
    const value = await resolveTemplate(config.value, evaluate);
    setInput({ operation: config.operation, algorithm: config.algorithm, value });
    const bytes = isFileValue(value)
      ? await files.bytes(value, limits.maxFileBytes)
      : new TextEncoder().encode(textOf(value));
    if (config.operation === "hash") {
      return done(encoded(await hashOf(config.algorithm, bytes), config.encoding));
    }
    const secret = await resolveText(config.secret, evaluate);
    if (secret === "") throw new Error("Enter the secret to sign with.");
    const key = new TextEncoder().encode(secret);
    return done(encoded(await hmacOf(config.algorithm, key, bytes), config.encoding));
  },
};
