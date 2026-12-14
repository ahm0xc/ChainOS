import { Outlet, useAsyncData } from "@hamur/adapter-react";

import { AppSidebar } from "#app/components/app/app-sidebar";
import { SidebarInset, SidebarProvider } from "#app/components/ui/sidebar";
import { useLoaded } from "#app/hooks/use-loaded";
import { getSession, listProjects } from "#server";

export default function Shell() {
  const session = useLoaded(useAsyncData(getSession));
  const projects = useLoaded(useAsyncData(listProjects));

  return (
    <SidebarProvider>
      {session && <AppSidebar user={session.user} projects={projects} />}
      <SidebarInset className="min-w-0">
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}
