import { useRouter } from "@tanstack/react-router";

import { Link } from "~/components/app/link";
import { Badge } from "~/components/ui/badge";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import type { listMyTemplates } from "~/lib/templates/functions";

import { listingStatusOf } from "./template-meta";

export type TemplateRow = Awaited<ReturnType<typeof listMyTemplates>>[number];

const skeletonNameWidths = ["w-44", "w-32", "w-40", "w-28", "w-36"];

function TemplatesTableHead() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Name</TableHead>
        <TableHead>Version</TableHead>
        <TableHead>Link</TableHead>
        <TableHead>Listing</TableHead>
        <TableHead>Imports</TableHead>
        <TableHead>Source workflow</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function TemplatesTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Table>
      <TemplatesTableHead />
      <TableBody>
        {Array.from({ length: rows }, (_, index) => (
          <TableRow key={index} className="hover:bg-transparent">
            <TableCell>
              <Skeleton
                className={`h-3 ${skeletonNameWidths[index % skeletonNameWidths.length]}`}
              />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-8" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-[22px] w-12 rounded-[6px]" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-[22px] w-16 rounded-[6px]" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-8" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-28" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function TemplatesTable({ templates }: { templates: TemplateRow[] }) {
  const router = useRouter();

  function open(template: TemplateRow) {
    void router.navigate({
      to: "/templates/$templateId",
      params: { templateId: template.id },
    });
  }

  return (
    <Table>
      <TemplatesTableHead />
      <TableBody>
        {templates.map((template) => (
          <TableRow key={template.id} className="cursor-pointer" onClick={() => open(template)}>
            <TableCell className="text-fg-primary max-w-[280px] truncate font-medium">
              <span className="flex min-w-0 items-center gap-2">
                <Link
                  to="/templates/$templateId"
                  params={{ templateId: template.id }}
                  className="focus-visible:outline-ring truncate rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={(event) => event.stopPropagation()}
                >
                  {template.name}
                </Link>
                {template.canUpdate ? <Badge variant="warning">Update available</Badge> : null}
              </span>
            </TableCell>
            <TableCell className="tabular-nums">{template.latestVersion}</TableCell>
            <TableCell>
              <Badge variant={template.isShared ? "success" : "secondary"}>
                {template.isShared ? "On" : "Off"}
              </Badge>
            </TableCell>
            <TableCell>{listingStatusOf(template)}</TableCell>
            <TableCell className="tabular-nums">{template.importCount}</TableCell>
            <TableCell onClick={(event) => event.stopPropagation()}>
              {template.workflowId && template.projectSlug && template.workflowName ? (
                <Link
                  to="/p/$projectSlug/$workflowId"
                  params={{
                    projectSlug: template.projectSlug,
                    workflowId: template.workflowId,
                  }}
                  className="text-fg-secondary hover:text-fg-primary focus-visible:outline-ring rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {template.workflowName}
                </Link>
              ) : (
                <span className="text-fg-faint">Gone</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
