import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";

import { auth, socialProviders } from "~/lib/auth";
import {
  canAddAccount,
  listDeviceAccounts,
  signOutCurrentAccount,
  switchAccount,
} from "~/lib/auth/accounts";

export const getSession = createServerFn({ method: "GET" }).handler(() =>
  auth.api.getSession({ headers: getRequestHeaders() }),
);

export const getAppSession = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  return { user: session.user, accounts: await listDeviceAccounts(headers, session.user.id) };
});

export const getSocialProviders = createServerFn({ method: "GET" }).handler(() => socialProviders);

export const getCanAddAccount = createServerFn({ method: "GET" }).handler(() =>
  canAddAccount(getRequestHeaders()),
);

export const switchToAccount = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(({ data }) => switchAccount(getRequestHeaders(), data.userId));

export const signOutAccount = createServerFn({ method: "POST" }).handler(() =>
  signOutCurrentAccount(getRequestHeaders()),
);
