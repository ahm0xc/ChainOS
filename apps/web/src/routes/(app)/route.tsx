import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)")({
  beforeLoad: async ({ context, cause }) => {
    const session = await context.appSession.load(cause);
    if (!session) throw redirect({ to: "/login" });
    return session;
  },
  component: Outlet,
});
