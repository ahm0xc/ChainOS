import { Link } from "@hamur/adapter-react";
import { FolderSimpleIcon } from "@phosphor-icons/react";

import { PageHeader } from "#app/components/app/page";
import { Button } from "#app/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";

export default function ProjectNotFound() {
  return (
    <>
      <PageHeader title="Project not found" />
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderSimpleIcon weight="fill" />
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
