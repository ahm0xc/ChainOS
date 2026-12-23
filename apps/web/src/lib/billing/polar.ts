import { createPolarCore } from "@polar-sh/sdk/2026-10";
import type { PolarCore } from "@polar-sh/sdk/2026-10";

import { env } from "~/env";

import { billingEnabled } from "./config";

export const polarClient: PolarCore | null =
  billingEnabled && env.INTERNAL_POLAR_ACCESS_TOKEN
    ? createPolarCore({
        accessToken: env.INTERNAL_POLAR_ACCESS_TOKEN,
        environment: env.INTERNAL_POLAR_SERVER,
      })
    : null;
