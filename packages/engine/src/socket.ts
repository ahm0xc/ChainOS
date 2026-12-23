import { lookup } from "node:dns/promises";
import { connect as connectTcp, isIP } from "node:net";
import type { Socket } from "node:net";
import { checkServerIdentity, connect as connectTls } from "node:tls";
import type { PeerCertificate, TLSSocket } from "node:tls";

import { isPrivateAddress } from "./network-guard.ts";
import type { PluginSocket } from "./plugins/contract.ts";

export type OpenSocketInput = {
  host: string;
  port: number;
  tls: boolean;
  timeoutMs: number;
  maxBufferedBytes: number;
  allowPrivateNetwork: boolean;
  signal?: AbortSignal;
  ca?: string;
};

const minTlsVersion = "TLSv1.2";

function secondsOf(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function resolveAddress(host: string, allowPrivateNetwork: boolean) {
  const blocked = `The connection to ${host} was blocked because it is a private or local address.`;
  if (isIP(host)) {
    if (!allowPrivateNetwork && isPrivateAddress(host)) throw new Error(blocked);
    return host;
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
  return first.address;
}

function tlsOptions(host: string, ca: string | undefined) {
  return {
    servername: isIP(host) ? undefined : host,
    checkServerIdentity: (_: string, cert: PeerCertificate) => checkServerIdentity(host, cert),
    minVersion: minTlsVersion,
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
  } as const;
}

function waitForConnection(
  socket: Socket,
  readyEvent: "connect" | "secureConnect",
  describe: { host: string; port: number; timeoutMs: number; signal?: AbortSignal },
) {
  return new Promise<void>((resolve, reject) => {
    const target = `${describe.host}:${describe.port}`;
    const finish = (error?: Error) => {
      clearTimeout(timer);
      socket.off(readyEvent, onReady);
      socket.off("error", onError);
      describe.signal?.removeEventListener("abort", onAbort);
      if (!error) return resolve();
      socket.destroy();
      reject(error);
    };
    const onReady = () => finish();
    const onError = (error: Error) =>
      finish(new Error(`Could not connect to ${target}: ${messageOf(error)}`));
    const onAbort = () =>
      finish(describe.signal?.reason ?? new Error("The connection was stopped."));
    const timer = setTimeout(
      () =>
        finish(
          new Error(`Could not connect to ${target} within ${secondsOf(describe.timeoutMs)}.`),
        ),
      describe.timeoutMs,
    );
    socket.once(readyEvent, onReady);
    socket.once("error", onError);
    describe.signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function wrapSocket(initial: Socket | TLSSocket, input: OpenSocketInput, secure: boolean) {
  const { host, signal } = input;
  let current: Socket | TLSSocket = initial;
  let isSecure = secure;
  let chunks: Uint8Array[] = [];
  let buffered = 0;
  let ended = false;
  let closed = false;
  let failure: unknown = null;
  let waiter: {
    resolve: (chunk: Uint8Array | null) => void;
    reject: (error: unknown) => void;
  } | null = null;
  let detach = () => {};

  function settleWaiter() {
    if (!waiter) return;
    const pending = waiter;
    if (failure) {
      waiter = null;
      pending.reject(failure);
    } else if (chunks.length > 0) {
      waiter = null;
      pending.resolve(takeChunk());
    } else if (ended || closed) {
      waiter = null;
      pending.resolve(null);
    }
  }

  function takeChunk() {
    const chunk = chunks.shift()!;
    buffered -= chunk.byteLength;
    if (current.isPaused() && buffered < input.maxBufferedBytes) current.resume();
    return chunk;
  }

  function fail(error: unknown) {
    if (failure || closed) return;
    failure = error;
    current.destroy();
    settleWaiter();
  }

  function attach(socket: Socket) {
    const onData = (data: Buffer) => {
      chunks.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      buffered += data.byteLength;
      if (buffered >= input.maxBufferedBytes) socket.pause();
      settleWaiter();
    };
    const onEnd = () => {
      ended = true;
      settleWaiter();
    };
    const onError = (error: Error) =>
      fail(new Error(`The connection to ${host} failed: ${messageOf(error)}`));
    socket.on("data", onData);
    socket.on("end", onEnd);
    socket.on("close", onEnd);
    socket.on("error", onError);
    return () => {
      socket.off("data", onData);
      socket.off("end", onEnd);
      socket.off("close", onEnd);
      socket.off("error", onError);
    };
  }

  const onAbort = () => fail(signal?.reason ?? new Error("The connection was stopped."));
  signal?.addEventListener("abort", onAbort, { once: true });
  detach = attach(current);

  function assertOpen() {
    if (failure) throw failure;
    if (closed || ended) throw new Error(`The connection to ${host} is closed.`);
  }

  const socket: PluginSocket = {
    read() {
      if (waiter) return Promise.reject(new Error("Wait for the previous read to finish first."));
      if (failure) return Promise.reject(failure);
      if (chunks.length > 0) return Promise.resolve(takeChunk());
      if (ended || closed) return Promise.resolve(null);
      return new Promise<Uint8Array | null>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            fail(
              new Error(
                `${host} did not send anything for ${secondsOf(input.timeoutMs)}, so the connection was closed.`,
              ),
            ),
          input.timeoutMs,
        );
        waiter = {
          resolve: (chunk) => {
            clearTimeout(timer);
            resolve(chunk);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        };
      });
    },
    write(data) {
      try {
        assertOpen();
      } catch (error) {
        return Promise.reject(error);
      }
      return new Promise<void>((resolve, reject) => {
        current.write(data, (error) => {
          if (!error) return resolve();
          const wrapped = new Error(`The connection to ${host} failed: ${messageOf(error)}`);
          fail(wrapped);
          reject(failure ?? wrapped);
        });
      });
    },
    async startTls() {
      assertOpen();
      if (isSecure) throw new Error(`The connection to ${host} is already secure.`);
      if (waiter) throw new Error("Wait for the previous read to finish first.");
      if (chunks.length > 0) {
        const error = new Error(
          `${host} sent data before the secure connection started, so the connection was closed.`,
        );
        fail(error);
        throw error;
      }
      const plain = current;
      detach();
      plain.on("error", () => {});
      const upgraded = connectTls({ socket: plain, ...tlsOptions(host, input.ca) });
      current = upgraded;
      try {
        await waitForConnection(upgraded, "secureConnect", {
          host,
          port: input.port,
          timeoutMs: input.timeoutMs,
          signal,
        });
      } catch (error) {
        failure = error;
        plain.destroy();
        throw error;
      }
      isSecure = true;
      detach = attach(upgraded);
    },
    close() {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", onAbort);
      try {
        current.destroy();
      } catch {}
      chunks = [];
      buffered = 0;
      settleWaiter();
    },
  };
  return socket;
}

export async function openSocket(input: OpenSocketInput): Promise<PluginSocket> {
  const host = input.host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (input.signal?.aborted) throw input.signal.reason;
  const address = await resolveAddress(host, input.allowPrivateNetwork);
  if (input.signal?.aborted) throw input.signal.reason;
  const describe = { host, port: input.port, timeoutMs: input.timeoutMs, signal: input.signal };
  const raw = input.tls
    ? connectTls({ host: address, port: input.port, ...tlsOptions(host, input.ca) })
    : connectTcp({ host: address, port: input.port });
  await waitForConnection(raw, input.tls ? "secureConnect" : "connect", describe);
  return wrapSocket(raw, { ...input, host }, input.tls);
}
