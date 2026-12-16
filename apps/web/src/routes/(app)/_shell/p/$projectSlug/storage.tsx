import { DatabaseIcon as DatabaseBoldIcon } from "@solar-icons/react/bold/database";
import { DatabaseIcon } from "@solar-icons/react/outline/database";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "~/components/ui/code-block";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Skeleton } from "~/components/ui/skeleton";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import { getProject } from "~/lib/projects/functions";
import { deleteStorageEntry, getStorageEntry, listStorageEntries } from "~/lib/storage/functions";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

type StorageSearch = { key?: string };

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/storage")({
  validateSearch: (search: Record<string, unknown>): StorageSearch => ({
    key: typeof search.key === "string" ? search.key : undefined,
  }),
  loader: async ({ params, parentMatchPromise }) => {
    const project =
      (await parentMatchPromise).loaderData ??
      (await getProject({ data: { slug: params.projectSlug } }));
    const entries = await listStorageEntries({ data: { projectId: project.id } });
    return { entries };
  },
  component: ProjectStorage,
  pendingComponent: ProjectStoragePending,
});

type Project = { id: string; name: string; slug: string };
type Entry = Awaited<ReturnType<typeof listStorageEntries>>[number];
type StoredValue = NonNullable<Awaited<ReturnType<typeof getStorageEntry>>>;

function valueType(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function StorageShell({ children }: { children: ReactNode }) {
  return (
    <Tray>
      <TrayHeader>
        <DatabaseBoldIcon />
        <TrayTitle>Storage</TrayTitle>
        <TrayDescription>Values the Storage node keeps between runs.</TrayDescription>
      </TrayHeader>
      <TrayPanel className="grid h-[min(680px,calc(100dvh-210px))] min-h-[420px] grid-rows-[minmax(0,200px)_minmax(0,1fr)] md:grid-cols-[272px_minmax(0,1fr)] md:grid-rows-1">
        {children}
      </TrayPanel>
    </Tray>
  );
}

function KeyList({
  entries,
  selected,
  onSelect,
}: {
  entries: Entry[];
  selected: string | undefined;
  onSelect: (key: string) => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = query
    ? entries.filter((entry) => entry.key.toLowerCase().includes(query))
    : entries;

  return (
    <aside className="border-edge-row flex min-h-0 flex-col border-b-[0.5px] md:border-r-[0.5px] md:border-b-0">
      <div className="border-edge-row border-b-[0.5px] p-2">
        <InputGroup>
          <InputGroupAddon>
            <MagnifierIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search keys"
            placeholder={`Search ${entries.length} ${entries.length === 1 ? "key" : "keys"}`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </div>
      <nav aria-label="Stored keys" className="min-h-0 grow scrollbar-thin overflow-y-auto p-1.5">
        {matches.map((entry) => (
          <button
            key={entry.key}
            type="button"
            data-active={entry.key === selected || undefined}
            aria-current={entry.key === selected || undefined}
            onClick={() => onSelect(entry.key)}
            className="text-fg-tertiary hover:bg-surface-hover hover:text-fg-secondary focus-visible:outline-ring data-active:bg-surface-raised data-active:text-fg-primary flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left transition-colors duration-150 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            <span className="min-w-0 grow truncate font-mono text-[12.5px]/5">{entry.key}</span>
            <span className="text-fg-faint shrink-0 text-[11.5px]/4">
              <TimeAgo timestamp={entry.updatedAt} />
            </span>
          </button>
        ))}
        {matches.length === 0 && (
          <p className="text-fg-tertiary px-2.5 py-1.5 text-[13px]/5 tracking-[-0.005em]">
            No key matches “{search.trim()}”
          </p>
        )}
      </nav>
    </aside>
  );
}

function ValuePane({
  project,
  entry,
  onDeleted,
}: {
  project: Project;
  entry: Entry;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const cache = useRef(new Map<string, StoredValue | null>());
  const [loaded, setLoaded] = useState<{ key: string; value: StoredValue | null }>();
  const cacheKey = `${entry.key}:${entry.updatedAt}`;

  useEffect(() => {
    const cached = cache.current.get(cacheKey);
    if (cached !== undefined) {
      setLoaded({ key: cacheKey, value: cached });
      return;
    }
    let cancelled = false;
    getStorageEntry({ data: { projectId: project.id, key: entry.key } })
      .then((value) => {
        cache.current.set(cacheKey, value);
        if (!cancelled) setLoaded({ key: cacheKey, value });
      })
      .catch((error: unknown) => {
        if (!cancelled) notifyError("Couldn’t load the stored value", error);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, entry.key, project.id]);

  async function remove() {
    try {
      await deleteStorageEntry({ data: { projectId: project.id, key: entry.key } });
      onDeleted();
      await router.invalidate();
      notifySuccess(`Deleted ${entry.key}`);
    } catch (error) {
      notifyError("Couldn’t delete the stored value", error);
    }
  }

  const stored = loaded?.key === cacheKey ? loaded.value : undefined;
  const text = stored ? JSON.stringify(stored.value, null, 2) : "";

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="border-edge-row flex min-h-12 items-center gap-2.5 border-b-[0.5px] py-2 pr-2.5 pl-[18px]">
        <h3 className="text-fg-primary min-w-0 truncate font-mono text-[13px]/5 font-medium">
          {entry.key}
        </h3>
        {stored && <Badge variant="outline">{valueType(stored.value)}</Badge>}
        <span className="text-fg-tertiary ml-auto shrink-0 text-[12.5px]/[18px] max-sm:hidden">
          Updated <TimeAgo timestamp={entry.updatedAt} />
        </span>
        <ConfirmDialog
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={`Delete ${entry.key}`}>
              <TrashBinTrashIcon />
            </Button>
          }
          title={`Delete ${entry.key}?`}
          description="Workflows that read this key get an empty value until something sets it again."
          confirmLabel="Delete value"
          cancelLabel="Keep value"
          onConfirm={remove}
        />
      </header>
      <div className="flex min-h-0 grow flex-col p-3">
        {stored === undefined ? (
          <div className="flex flex-col gap-2 p-2">
            {["w-40", "w-64", "w-52", "w-32"].map((width) => (
              <Skeleton key={width} className={`h-3 ${width} max-w-full`} />
            ))}
          </div>
        ) : stored === null ? (
          <p className="text-fg-tertiary p-2 text-[13px]/5 tracking-[-0.005em]">
            This key no longer exists.
          </p>
        ) : (
          <CodeBlock className="min-h-0 grow">
            <CodeBlockActions>
              <CodeBlockCopyButton value={text} />
            </CodeBlockActions>
            <CodeBlockContent lineNumbers wrap className="grow">
              {text}
            </CodeBlockContent>
          </CodeBlock>
        )}
      </div>
    </section>
  );
}

function Storage({ project, entries }: { project: Project; entries: Entry[] }) {
  const { key } = Route.useSearch();
  const navigate = Route.useNavigate();
  const selected = entries.find((entry) => entry.key === key) ?? entries[0];

  function select(next: string | undefined) {
    void navigate({ search: { key: next }, replace: true, resetScroll: false });
  }

  if (entries.length === 0) {
    return (
      <Tray>
        <TrayHeader>
          <DatabaseBoldIcon />
          <TrayTitle>Storage</TrayTitle>
          <TrayDescription>Values the Storage node keeps between runs.</TrayDescription>
        </TrayHeader>
        <TrayPanel>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <DatabaseIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing stored yet</EmptyTitle>
              <EmptyDescription>
                Add a Storage node to a workflow to keep a value such as a counter or the last id
                you processed.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </TrayPanel>
      </Tray>
    );
  }

  return (
    <StorageShell>
      <KeyList entries={entries} selected={selected?.key} onSelect={select} />
      {selected && (
        <ValuePane project={project} entry={selected} onDeleted={() => select(undefined)} />
      )}
    </StorageShell>
  );
}

function ProjectStorage() {
  const { entries } = Route.useLoaderData();
  const project = projectRoute.useLoaderData();

  return (
    <PageBody>
      <Storage project={project} entries={entries} />
    </PageBody>
  );
}

function ProjectStoragePending() {
  return (
    <PageBody>
      <StorageShell>
        <aside className="border-edge-row flex min-h-0 flex-col gap-1 border-b-[0.5px] p-2 md:border-r-[0.5px] md:border-b-0">
          <Skeleton className="mb-1.5 h-8 w-full" />
          {["w-32", "w-24", "w-40", "w-28"].map((width) => (
            <div key={width} className="px-2.5 py-1.5">
              <Skeleton className={cn("my-1 h-3", width)} />
            </div>
          ))}
        </aside>
        <section className="flex flex-col gap-2 p-5">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="mt-4 h-3 w-64 max-w-full" />
          <Skeleton className="h-3 w-52 max-w-full" />
        </section>
      </StorageShell>
    </PageBody>
  );
}
