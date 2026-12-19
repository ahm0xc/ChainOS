import { sentinelClient } from "@better-auth/infra/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { polarClient } from "@polar-sh/better-auth/client";
import { emailOTPClient, lastLoginMethodClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { sentinelEnabled } from "./sentinel";

export const authClient = createAuthClient({
  plugins: [
    lastLoginMethodClient(),
    emailOTPClient(),
    oauthProviderClient(),
    polarClient(),
    ...(sentinelEnabled() ? [sentinelClient()] : []),
  ],
});

export function followOAuthRedirect(data: unknown) {
  if (!data || typeof data !== "object") return false;
  const { redirect, url } = data as { redirect?: unknown; url?: unknown };
  if (redirect !== true || typeof url !== "string") return false;
  window.location.href = url;
  return true;
}
