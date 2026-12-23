import type { PluginNet, PluginSocket, PluginSocketRequest } from "../contract.ts";

export type ScriptStep =
  | { client: string }
  | { server: string | Uint8Array }
  | { capture: string }
  | { tls: true };

export type ScriptedNet = {
  net: PluginNet;
  requests: PluginSocketRequest[];
  captured: string[];
  sockets: { closed: () => boolean; remaining: () => number; tls: () => boolean }[];
};

export function c(line: string): ScriptStep {
  return { client: `${line}\r\n` };
}

export function s(text: string | Uint8Array): ScriptStep {
  return { server: text };
}

function binary(data: string | Uint8Array) {
  return Buffer.from(typeof data === "string" ? Buffer.from(data, "utf8") : data).toString(
    "latin1",
  );
}

function chunksOf(data: string | Uint8Array, chunkSize: number) {
  const bytes = typeof data === "string" ? new Uint8Array(Buffer.from(data, "utf8")) : data;
  const chunks: Uint8Array[] = [];
  for (let index = 0; index < bytes.length; index += chunkSize) {
    chunks.push(bytes.slice(index, index + chunkSize));
  }
  return chunks;
}

// A fake server that plays a transcript: it checks every byte the client writes against the next
// client step and answers with the server steps, cut into chunks of chunkSize bytes.
function scriptedSocket(steps: ScriptStep[], chunkSize: number, captured: string[]) {
  let index = 0;
  let written = "";
  let closed = false;
  let secured = false;
  let failure: Error | null = null;
  const queue: Uint8Array[] = [];
  let wake: (() => void) | null = null;

  function notify() {
    const resume = wake;
    wake = null;
    resume?.();
  }

  function advance() {
    while (index < steps.length && !failure) {
      const step = steps[index] as ScriptStep;
      if ("server" in step) {
        queue.push(...chunksOf(step.server, chunkSize));
        index++;
        continue;
      }
      if ("client" in step) {
        const expected = binary(step.client);
        const got = written.slice(0, expected.length);
        if (!expected.startsWith(got)) {
          failure = new Error(
            `Expected the client to write ${JSON.stringify(expected)}, got ${JSON.stringify(written)}`,
          );
          break;
        }
        if (written.length < expected.length) break;
        written = written.slice(expected.length);
        index++;
        continue;
      }
      if ("capture" in step) {
        const at = written.indexOf(step.capture);
        if (at < 0) break;
        captured.push(written.slice(0, at + step.capture.length));
        written = written.slice(at + step.capture.length);
        index++;
        continue;
      }
      break;
    }
    notify();
  }

  const socket: PluginSocket = {
    read: async () => {
      for (;;) {
        const chunk = queue.shift();
        if (chunk) return chunk;
        if (closed || failure || index >= steps.length) return null;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    },
    write: async (data) => {
      if (closed) throw new Error("The socket is closed.");
      if (index >= steps.length)
        throw new Error(`Unexpected write after the script ended: ${JSON.stringify(binary(data))}`);
      written += binary(data);
      advance();
      if (failure) throw failure;
    },
    startTls: async () => {
      const step = steps[index];
      if (!step || !("tls" in step)) throw new Error("The script did not expect STARTTLS here.");
      secured = true;
      index++;
      advance();
    },
    close: () => {
      closed = true;
      notify();
    },
  };
  advance();
  return {
    socket,
    state: { closed: () => closed, remaining: () => steps.length - index, tls: () => secured },
  };
}

export function scriptedNet(
  scripts: ScriptStep[][],
  options: { chunkSize?: number } = {},
): ScriptedNet {
  const requests: PluginSocketRequest[] = [];
  const captured: string[] = [];
  const sockets: ScriptedNet["sockets"] = [];
  let next = 0;
  return {
    requests,
    captured,
    sockets,
    net: {
      connect: async (request) => {
        requests.push(request);
        const steps = scripts[next++];
        if (!steps) throw new Error("The script has no more connections.");
        const { socket, state } = scriptedSocket(steps, options.chunkSize ?? 1 << 20, captured);
        sockets.push(state);
        return socket;
      },
    },
  };
}
