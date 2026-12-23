import { defaultLimits } from "@repo/engine";
import type { EngineLimits } from "@repo/engine";

import { env } from "~/env";
import { binaryDataConfig } from "~/lib/binary-data/config";

export function engineLimits(): EngineLimits {
  return {
    ...defaultLimits,
    sandboxMemoryBytes: env.SANDBOX_MEMORY_MB * 1024 * 1024,
    codeTimeoutMs: env.CODE_TIMEOUT_SECONDS * 1000,
    maxLoopIterations: env.MAX_LOOP_ITERATIONS,
    maxWaitMs: env.MAX_WAIT_DAYS * 24 * 60 * 60_000,
    maxFileBytes: binaryDataConfig().maxFileBytes,
    allowPrivateNetwork: env.ALLOW_PRIVATE_NETWORK === "true",
  };
}
