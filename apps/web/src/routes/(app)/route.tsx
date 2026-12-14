import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { getAppSession } from "~/lib/auth/functions";

export const Route = createFileRoute("/(app)")({
  beforeLoad: async () => {
    const session = await getAppSession();
    if (!session) throw redirect({ to: "/login" });
    return session;
  },
  component: Outlet,
});
