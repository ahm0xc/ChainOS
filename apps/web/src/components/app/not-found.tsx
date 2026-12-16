import { MagnifierIcon as MagnifierBoldIcon } from "@solar-icons/react/bold/magnifier";
import { Link } from "@tanstack/react-router";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";

export function NotFound() {
  return (
    <div className="bg-surface-main flex min-h-svh items-center justify-center p-6">
      <Empty className="max-w-md flex-none">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MagnifierBoldIcon />
          </EmptyMedia>
          <EmptyTitle>This page doesn’t exist</EmptyTitle>
          <EmptyDescription>
            The link may be old, or the project or workflow was moved to the trash.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="secondary" nativeButton={false} render={<Link to="/" />}>
            Go to overview
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
