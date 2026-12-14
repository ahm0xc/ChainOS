import { defaultLimits } from "@repo/engine";
import type { EngineLimits } from "@repo/engine";

import { binaryDataConfig } from "../binary-data/config";
import { env } from "../env";

export function engineLimits(): EngineLimits {
  return {
    ...defaultLimits,
    sandboxMemoryBytes: env.SANDBOX_MEMORY_MB * 1024 * 1024,
    codeTimeoutMs: env.CODE_TIMEOUT_SECONDS * 1000,
    maxLoopIterations: env.MAX_LOOP_ITERATIONS,
    maxFileBytes: binaryDataConfig().maxFileBytes,
    allowPrivateNetwork: env.ALLOW_PRIVATE_NETWORK === "true",
  };
}
