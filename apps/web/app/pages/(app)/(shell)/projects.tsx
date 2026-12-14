import { Link, useAsyncData } from "@hamur/adapter-react";
import { PlusIcon } from "@phosphor-icons/react";

import { NewProjectDialog } from "#app/components/app/new-project-dialog";
import { PageBody, PageHeader } from "#app/components/app/page";
import { Badge } from "#app/components/ui/badge";
import { Button } from "#app/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "#app/components/ui/card";
import { useLoaded } from "#app/hooks/use-loaded";
import { listProjects } from "#server";

export default function Projects() {
  const projects = useLoaded(useAsyncData(listProjects));

  return (
    <>
      <PageHeader title="Projects">
        <NewProjectDialog
          trigger={
            <Button>
              <PlusIcon data-icon="inline-start" />
              New project
            </Button>
          }
        />
      </PageHeader>
      <PageBody>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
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
                  render={<Link to={`/p/${project.slug}`} />}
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
