import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export function createLandingEnv(runtimeEnv: Record<string, string | undefined>) {
  return createEnv({
    server: {
      DOCS_URL: z.url().default("https://docs-chainos.ahm0xc.me"),
    },
    runtimeEnv,
    emptyStringAsUndefined: true,
  });
}
