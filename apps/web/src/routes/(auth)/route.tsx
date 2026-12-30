import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { getCanAddAccount, getSession } from "~/lib/auth/functions";

type AuthSearch = { addAccount?: true; error?: string };

export const Route = createFileRoute("/(auth)")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    ...(search.addAccount === true ? { addAccount: true } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  beforeLoad: async ({ search }) => {
    const session = await getSession();
    if (!session) return;
    if (search.addAccount && (await getCanAddAccount())) return;
    throw redirect({ to: "/" });
  },
  component: Outlet,
});
