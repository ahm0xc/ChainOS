import { Link } from "@hamur/adapter-react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";

import { Button } from "#app/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";

export function NotFound() {
  return (
    <div className="bg-surface-main flex min-h-svh items-center justify-center p-6">
      <Empty className="max-w-md flex-none">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MagnifyingGlassIcon weight="fill" />
          </EmptyMedia>
          <EmptyTitle>This page doesn’t exist</EmptyTitle>
          <EmptyDescription>
            The link may be old, or the project or workflow was moved to the trash.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="secondary" render={<Link to="/" />}>
            Go to overview
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
