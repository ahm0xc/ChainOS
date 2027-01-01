import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";

import { assistantEnabled } from "~/lib/assistant/config";
import { auth, signInMethods, signUpState } from "~/lib/auth";
import {
  canAddAccount,
  listDeviceAccounts,
  signOutCurrentAccount,
  switchAccount,
} from "~/lib/auth/accounts";
import { isAdminUser } from "~/lib/auth/session";
import { billingEnabled } from "~/lib/billing/config";
import { getBillingAccount } from "~/lib/billing/service";
import { uploadedAvatarUrlOf } from "~/lib/binary-data/avatar-files";

export const getSession = createServerFn({ method: "GET" }).handler(() =>
  auth.api.getSession({ headers: getRequestHeaders() }),
);

export const getAppSession = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  const [image, accounts, billing] = await Promise.all([
    uploadedAvatarUrlOf(session.user),
    listDeviceAccounts(headers, session.user.id),
    billingEnabled ? getBillingAccount(session.user.id) : null,
  ]);
  return {
    user: { ...session.user, image },
    accounts,
    isAdmin: isAdminUser(session.user),
    billing: { enabled: billingEnabled, chosen: !billingEnabled || billing !== null },
    assistant: { enabled: assistantEnabled },
  };
});

export const getSignInMethods = createServerFn({ method: "GET" }).handler(async () => ({
  ...signInMethods,
  ...(await signUpState()),
}));

export const getCanAddAccount = createServerFn({ method: "GET" }).handler(() =>
  canAddAccount(getRequestHeaders()),
);

export const switchToAccount = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(({ data }) => switchAccount(getRequestHeaders(), data.userId));

export const signOutAccount = createServerFn({ method: "POST" }).handler(() =>
  signOutCurrentAccount(getRequestHeaders()),
);
