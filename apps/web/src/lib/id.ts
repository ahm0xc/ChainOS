const tokenAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const sequenceLimit = 0x1000;
const last = { time: 0, sequence: 0 };

// The 12 bits after the timestamp count up within a millisecond, so ids made by one server sort in the order they were made.
export function uuidv7() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const now = Date.now();
  if (now > last.time) {
    last.time = now;
    last.sequence = (((bytes[6]! & 0x07) << 8) | bytes[7]!) >>> 0;
  } else if (++last.sequence === sequenceLimit) {
    last.time += 1;
    last.sequence = 0;
  }
  const time = BigInt(last.time);
  for (let index = 0; index < 6; index++) {
    bytes[index] = Number((time >> BigInt(8 * (5 - index))) & 0xffn);
  }
  bytes[6] = 0x70 | (last.sequence >> 8);
  bytes[7] = last.sequence & 0xff;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const value = hex(bytes);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

// No id made at or after this time sorts below it, so it can bound a range of ids by time.
export function smallestUuidv7At(time: number) {
  const value = Math.max(0, Math.floor(time)).toString(16).padStart(12, "0");
  return `${value.slice(0, 8)}-${value.slice(8)}-7000-8000-000000000000`;
}

export function randomToken(length = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => tokenAlphabet[byte % tokenAlphabet.length]).join("");
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
