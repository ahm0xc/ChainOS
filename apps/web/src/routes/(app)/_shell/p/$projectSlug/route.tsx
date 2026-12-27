import { FolderIcon as FolderBoldIcon } from "@solar-icons/react/bold/folder";
import { Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Link } from "~/components/app/link";
import { PageHeader } from "~/components/app/page";
import { PendingOutlet } from "~/components/app/pending-outlet";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { getProject } from "~/lib/projects/functions";
import { layoutStaleTime } from "~/lib/router/invalidate";

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug")({
  staleTime: layoutStaleTime,
  loader: ({ params }) => getProject({ data: { slug: params.projectSlug } }),
  component: ProjectLayout,
  pendingComponent: ProjectPending,
  notFoundComponent: ProjectNotFound,
});

const tabs = [
  { value: "workflows", label: "Workflows", to: "/p/$projectSlug" },
  { value: "runs", label: "Runs", to: "/p/$projectSlug/runs" },
  { value: "secrets", label: "Secrets", to: "/p/$projectSlug/secrets" },
  { value: "plugins", label: "Plugins", to: "/p/$projectSlug/plugins" },
  { value: "storage", label: "Storage", to: "/p/$projectSlug/storage" },
  { value: "settings", label: "Settings", to: "/p/$projectSlug/settings" },
] as const;

function ProjectFrame({ name, children }: { name: string | undefined; children: ReactNode }) {
  const { projectSlug } = Route.useParams();
  const navigate = Route.useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const section = pathname.replace(/\/$/, "").split("/")[3];
  const active = tabs.find((tab) => tab.value === section) ?? tabs[0];

  return (
    <>
      <PageHeader title={name} parent={<Link to="/projects">Projects</Link>} />
      <Tabs
        value={active.value}
        onValueChange={(value) => {
          const next = tabs.find((tab) => tab.value === value);
          if (next) {
            void navigate({ to: next.to, params: { projectSlug } });
          }
        }}
        className="mx-auto w-full max-w-[1120px] px-5 pt-1"
      >
        <TabsList variant="line">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {children}
    </>
  );
}

function ProjectLayout() {
  const project = Route.useLoaderData();

  return (
    <ProjectFrame name={project.name}>
      <Outlet />
    </ProjectFrame>
  );
}

function ProjectPending() {
  return (
    <ProjectFrame name={undefined}>
      <PendingOutlet from={Route.id} />
    </ProjectFrame>
  );
}

function ProjectNotFound() {
  return (
    <>
      <PageHeader title="Project not found" />
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderBoldIcon />
          </EmptyMedia>
          <EmptyTitle>This project isn’t here</EmptyTitle>
          <EmptyDescription>
            It may have been moved to the trash, or its address changed. Check the trash or pick a
            project from the sidebar.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="secondary" nativeButton={false} render={<Link to="/projects" />}>
            See all projects
          </Button>
        </EmptyContent>
      </Empty>
    </>
  );
}
