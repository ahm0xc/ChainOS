import { AddIcon } from "@solar-icons/react/outline/add";
import { createFileRoute } from "@tanstack/react-router";

import { Link } from "~/components/app/link";
import { NewProjectDialog } from "~/components/app/new-project-dialog";
import { PageBody, PageHeader } from "~/components/app/page";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import { listProjects } from "~/lib/projects/functions";

const freshForMs = 5_000;

export const Route = createFileRoute("/(app)/_shell/projects")({
  // The shell loads the same list for the sidebar. When it has only just loaded,
  // asking again would send an identical request that the browser queues behind
  // the first, doubling the wait.
  loader: async ({ parentMatchPromise }) => {
    const shell = await parentMatchPromise;
    if (shell.loaderData && Date.now() - shell.updatedAt < freshForMs) return shell.loaderData;
    return listProjects();
  },
  component: Projects,
  pendingComponent: ProjectsPending,
});

const skeletonNameWidths = ["w-32", "w-24", "w-40"];

function ProjectCardSkeleton({ nameWidth }: { nameWidth: string }) {
  return (
    <Card>
      <CardHeader>
        <Skeleton className={`my-1 h-3 ${nameWidth}`} />
        <Skeleton className="my-1 h-3 w-28" />
        <CardAction>
          <Skeleton className="h-[22px] w-[84px] rounded-[6px]" />
        </CardAction>
      </CardHeader>
      <CardFooter className="justify-end">
        <Skeleton className="h-7 w-[94px]" />
      </CardFooter>
    </Card>
  );
}

function ProjectsPage({ projects }: { projects?: Awaited<ReturnType<typeof listProjects>> }) {
  return (
    <>
      <PageHeader title="Projects">
        <NewProjectDialog
          trigger={
            <Button>
              <AddIcon data-icon="inline-start" />
              New project
            </Button>
          }
        />
      </PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {!projects &&
            skeletonNameWidths.map((nameWidth) => (
              <ProjectCardSkeleton key={nameWidth} nameWidth={nameWidth} />
            ))}
          {projects?.map((project) => (
            <Card key={project.id}>
              <CardHeader>
                <CardTitle className="truncate">{project.name}</CardTitle>
                <CardDescription className="truncate font-mono text-[12px]/5">
                  /p/{project.slug}
                </CardDescription>
                <CardAction>
                  <Badge variant="secondary">
                    {project.workflowCount} {project.workflowCount === 1 ? "workflow" : "workflows"}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardFooter className="justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/p/$projectSlug" params={{ projectSlug: project.slug }} />}
                >
                  Open project
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </PageBody>
    </>
  );
}

function Projects() {
  const projects = Route.useLoaderData();

  return <ProjectsPage projects={projects} />;
}

function ProjectsPending() {
  return <ProjectsPage />;
}
