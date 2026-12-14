import { Outlet, createFileRoute } from "@tanstack/react-router";

import { AppSidebar } from "~/components/app/app-sidebar";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { listProjects } from "~/lib/projects/functions";

export const Route = createFileRoute("/(app)/_shell")({
  loader: () => listProjects(),
  component: RouteComponent,
});

function RouteComponent() {
  const { user, accounts } = Route.useRouteContext();
  const projects = Route.useLoaderData();

  return (
    <SidebarProvider>
      <AppSidebar user={user} accounts={accounts} projects={projects} />
      <SidebarInset className="min-w-0">
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}
