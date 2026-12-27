import { Outlet, createFileRoute } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { AppSidebar } from "~/components/app/app-sidebar";
import { PendingOutlet } from "~/components/app/pending-outlet";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { useWarmRoutes } from "~/hooks/use-warm-routes";
import { listProjects } from "~/lib/projects/functions";
import { layoutStaleTime } from "~/lib/router/invalidate";

export const Route = createFileRoute("/(app)/_shell")({
  staleTime: layoutStaleTime,
  loader: () => listProjects(),
  component: RouteComponent,
  pendingComponent: ShellPending,
});

function Shell({
  projects,
  children,
}: {
  projects: ComponentProps<typeof AppSidebar>["projects"];
  children: ReactNode;
}) {
  const { user, accounts } = Route.useRouteContext();
  useWarmRoutes();

  return (
    <SidebarProvider>
      <AppSidebar user={user} accounts={accounts} projects={projects} />
      <SidebarInset className="min-w-0">{children}</SidebarInset>
    </SidebarProvider>
  );
}

function RouteComponent() {
  const projects = Route.useLoaderData();

  return (
    <Shell projects={projects}>
      <Outlet />
    </Shell>
  );
}

function ShellPending() {
  return (
    <Shell projects={[]}>
      <PendingOutlet from={Route.id} />
    </Shell>
  );
}
