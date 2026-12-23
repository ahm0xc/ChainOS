import type { PluginSocket } from "../contract.ts";

export type ByteReader = {
  line: () => Promise<Uint8Array>;
  bytes: (count: number) => Promise<Uint8Array>;
  pending: () => number;
  limit: (maxBytes: number) => void;
};

export type ByteReaderMessages = { closed: string; tooLarge: string };

const lineFeed = 10;
const carriageReturn = 13;

// Every byte taken counts against the current limit, so a server cannot make one reply grow without bound.
export function createByteReader(socket: PluginSocket, messages: ByteReaderMessages): ByteReader {
  let buffer = new Uint8Array(8192);
  let start = 0;
  let end = 0;
  let remaining = Number.POSITIVE_INFINITY;

  function append(chunk: Uint8Array) {
    if (end + chunk.length > buffer.length) {
      const live = end - start;
      const needed = live + chunk.length;
      if (needed > buffer.length) {
        let size = buffer.length;
        while (size < needed) size *= 2;
        const next = new Uint8Array(size);
        next.set(buffer.subarray(start, end));
        buffer = next;
      } else {
        buffer.copyWithin(0, start, end);
      }
      start = 0;
      end = live;
    }
    buffer.set(chunk, end);
    end += chunk.length;
  }

  async function nextChunk() {
    const chunk = await socket.read();
    if (!chunk) throw new Error(messages.closed);
    return chunk;
  }

  function spend(count: number) {
    if (count > remaining) throw new Error(messages.tooLarge);
    remaining -= count;
  }

  async function line() {
    let scanned = 0;
    for (;;) {
      const found = buffer.subarray(start + scanned, end).indexOf(lineFeed);
      if (found >= 0) {
        const stop = start + scanned + found;
        spend(stop + 1 - start);
        const cut = stop > start && buffer[stop - 1] === carriageReturn ? stop - 1 : stop;
        const out = buffer.slice(start, cut);
        start = stop + 1;
        return out;
      }
      scanned = end - start;
      if (scanned > remaining) throw new Error(messages.tooLarge);
      append(await nextChunk());
    }
  }

  async function bytes(count: number) {
    spend(count);
    const available = end - start;
    if (available >= count) {
      const out = buffer.slice(start, start + count);
      start += count;
      return out;
    }
    const out = new Uint8Array(count);
    out.set(buffer.subarray(start, end));
    let filled = available;
    start = 0;
    end = 0;
    while (filled < count) {
      const chunk = await nextChunk();
      const take = Math.min(chunk.length, count - filled);
      out.set(chunk.subarray(0, take), filled);
      filled += take;
      if (take < chunk.length) append(chunk.subarray(take));
    }
    return out;
  }

  return {
    line,
    bytes,
    pending: () => end - start,
    limit: (maxBytes) => {
      remaining = maxBytes;
    },
  };
}

const utf8Decoder = new TextDecoder("utf-8");

export function utf8Text(bytes: Uint8Array) {
  return utf8Decoder.decode(bytes);
}

export function utf8Bytes(text: string) {
  return new TextEncoder().encode(text);
}
