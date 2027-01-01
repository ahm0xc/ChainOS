import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { AssistantProvider } from "~/components/assistant/assistant-provider";

function browsedTemplateTokenOf(pathname: string) {
  const prefix = "/templates/browse/";
  if (!pathname.startsWith(prefix)) return null;
  return pathname.slice(prefix.length).split("/")[0] || null;
}

export const Route = createFileRoute("/(app)")({
  beforeLoad: async ({ context, cause, location }) => {
    const session = await context.appSession.load(cause);
    if (!session) {
      const token = browsedTemplateTokenOf(location.pathname);
      if (token) throw redirect({ to: "/t/$token", params: { token } });
      throw redirect({ to: "/login" });
    }
    const onPaywall = location.pathname === "/paywall" || location.pathname.startsWith("/paywall/");
    if (!session.billing.chosen && !onPaywall) throw redirect({ to: "/paywall" });
    return session;
  },
  component: AppRoute,
});

function AppRoute() {
  const enabled = Route.useRouteContext({ select: (context) => context.assistant.enabled });

  return (
    <AssistantProvider enabled={enabled}>
      <Outlet />
    </AssistantProvider>
  );
}
