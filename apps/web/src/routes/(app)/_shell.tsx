import { Outlet, createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ComponentProps, ReactNode } from "react";

import { AppSidebar } from "~/components/app/app-sidebar";
import { PendingOutlet } from "~/components/app/pending-outlet";
import { AssistantPanel } from "~/components/assistant/assistant-panel";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { useWarmRoutes } from "~/hooks/use-warm-routes";
import { adoptTimeZone, listProjects } from "~/lib/projects/functions";

export const Route = createFileRoute("/(app)/_shell")({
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
    <SidebarProvider className="md:h-svh">
      <AppSidebar user={user} accounts={accounts} projects={projects} />
      <SidebarInset data-scroll-restoration-id="main" className="min-w-0">
        {children}
      </SidebarInset>
      <AssistantPanel />
    </SidebarProvider>
  );
}

function RouteComponent() {
  const projects = Route.useLoaderData();
  const router = useRouter();
  const hasUnzonedProject = projects.some((project) => project.timezone === null);

  useEffect(() => {
    if (!hasUnzonedProject) return;
    adoptTimeZone({ data: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } })
      .then(() => router.invalidate())
      .catch(() => {});
  }, [hasUnzonedProject, router]);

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
