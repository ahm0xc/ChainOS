import { Link, createFileRoute, getRouteApi } from '@tanstack/react-router'
import { PlusIcon } from '@phosphor-icons/react'

import { NewProjectDialog } from '~/components/app/new-project-dialog'
import { PageBody, PageHeader } from '~/components/app/page'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'

const shellRoute = getRouteApi('/(app)/_shell')

export const Route = createFileRoute('/(app)/_shell/app/projects')({
  component: Projects,
})

function Projects() {
  const projects = shellRoute.useLoaderData()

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
                    {project.workflowCount}{' '}
                    {project.workflowCount === 1 ? 'workflow' : 'workflows'}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardFooter className="justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  nativeButton={false}
                  render={
                    <Link
                      to="/p/$projectSlug"
                      params={{ projectSlug: project.slug }}
                    />
                  }
                >
                  Open project
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </PageBody>
    </>
  )
}
