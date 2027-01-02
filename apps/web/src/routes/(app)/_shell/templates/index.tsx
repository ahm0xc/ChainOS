import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { createFileRoute, getRouteApi, useNavigate } from "@tanstack/react-router";

import { PageBody, PageHeader } from "~/components/app/page";
import { ImportFileButton } from "~/components/templates/import-file-dialog";
import { TemplateBrowse } from "~/components/templates/template-browse";
import { TemplatesTable, TemplatesTableSkeleton } from "~/components/templates/templates-table";
import type { TemplateRow } from "~/components/templates/templates-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import type { listProjects } from "~/lib/projects/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { isTemplateCategory } from "~/lib/templates/categories";
import { directoryIndexQueryOptions } from "~/lib/templates/directory-query";
import type { getDirectoryIndex } from "~/lib/templates/functions";
import { listMyTemplates } from "~/lib/templates/functions";

const shellRoute = getRouteApi("/(app)/_shell");

type TemplatesSearch = {
  tab: "browse" | "mine";
  category?: string;
  q?: string;
};

export const Route = createFileRoute("/(app)/_shell/templates/")({
  validateSearch: (search: Record<string, unknown>): TemplatesSearch => ({
    tab: search.tab === "mine" ? "mine" : "browse",
    category: isTemplateCategory(search.category) ? search.category : undefined,
    q: typeof search.q === "string" && search.q.trim() ? search.q : undefined,
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab }),
  shouldReload: ({ cause }) => cause !== "stay",
  loader: ({ deps, context }) =>
    streamed(async () => {
      if (deps.tab === "mine") {
        return { tab: "mine" as const, templates: await listMyTemplates() };
      }
      const index = await context.queryClient.ensureQueryData(directoryIndexQueryOptions());
      return { tab: "browse" as const, index };
    }),
  component: TemplatesPage,
  pendingComponent: TemplatesPending,
  pendingMs: 1000,
});

function TemplatesPage() {
  const data = useStreamed(Route.useLoaderData());
  const search = Route.useSearch();
  const projects = shellRoute.useLoaderData();
  const navigate = useNavigate();

  return (
    <TemplatesView
      tab={search.tab}
      category={search.category}
      query={search.q}
      data={data}
      projects={projects}
      onTabChange={(tab) =>
        void navigate({
          to: "/templates",
          search: { tab, category: search.category, q: search.q },
        })
      }
      onCategoryChange={(category) =>
        void navigate({
          to: "/templates",
          search: {
            tab: "browse",
            category: isTemplateCategory(category) ? category : undefined,
            q: search.q,
          },
        })
      }
      onQueryChange={(q) =>
        void navigate({
          to: "/templates",
          search: {
            tab: "browse",
            category: search.category,
            q: q.trim() ? q : undefined,
          },
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}

function TemplatesPending() {
  const search = Route.useSearch();
  return <TemplatesView tab={search.tab} category={search.category} query={search.q} />;
}

function TemplatesView({
  tab,
  category,
  query,
  data,
  projects = [],
  onTabChange,
  onCategoryChange,
  onQueryChange,
}: {
  tab: "browse" | "mine";
  category?: string;
  query?: string;
  data?:
    | { tab: "mine"; templates: TemplateRow[] }
    | { tab: "browse"; index: Awaited<ReturnType<typeof getDirectoryIndex>> };
  projects?: Awaited<ReturnType<typeof listProjects>>;
  onTabChange?: (tab: "browse" | "mine") => void;
  onCategoryChange?: (category: string) => void;
  onQueryChange?: (query: string) => void;
}) {
  return (
    <>
      <PageHeader title="Templates">
        <ImportFileButton projects={projects} />
      </PageHeader>
      <PageBody>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value === "browse" || value === "mine") onTabChange?.(value);
          }}
        >
          <TabsList>
            <TabsTrigger value="browse">Browse</TabsTrigger>
            <TabsTrigger value="mine">My templates</TabsTrigger>
          </TabsList>
          <TabsContent value="browse">
            <TemplateBrowse
              initialIndex={data?.tab === "browse" ? data.index : undefined}
              pending={!data}
              query={query}
              category={category}
              onCategoryChange={onCategoryChange ?? (() => {})}
              onQueryChange={onQueryChange ?? (() => {})}
            />
          </TabsContent>
          <TabsContent value="mine">
            <Tray>
              <TrayHeader>
                <Widget2BoldIcon />
                <TrayTitle>My templates</TrayTitle>
                <TrayDescription>
                  Templates you shared from a workflow, with their link and listing status.
                </TrayDescription>
              </TrayHeader>
              <TrayPanel>
                {!data && <TemplatesTableSkeleton />}
                {data?.tab === "mine" && data.templates.length > 0 && (
                  <TemplatesTable templates={data.templates} />
                )}
                {data?.tab === "mine" && data.templates.length === 0 && (
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Widget2BoldIcon />
                      </EmptyMedia>
                      <EmptyTitle>No templates yet</EmptyTitle>
                      <EmptyDescription>
                        Templates are created with the Share button in a workflow.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </TrayPanel>
            </Tray>
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
