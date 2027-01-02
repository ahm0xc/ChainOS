import { DatabaseIcon as DatabaseBoldIcon } from "@solar-icons/react/bold/database";
import { AddIcon } from "@solar-icons/react/outline/add";
import { AlignLeftIcon } from "@solar-icons/react/outline/align-left";
import { DatabaseIcon } from "@solar-icons/react/outline/database";
import { FlatBrushIcon } from "@solar-icons/react/outline/flat-brush";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { cn } from "cn";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { CodeBlockCopyButton } from "~/components/ui/code-block";
import { CodeInput } from "~/components/ui/code-input";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { FieldError } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Skeleton } from "~/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import { getProject } from "~/lib/projects/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";
import {
  deleteStorageEntry,
  getStorageEntry,
  listStorageEntries,
  setStorageEntry,
} from "~/lib/storage/functions";
import { jsonExtensions, wrappedJsonExtensions } from "~/lib/storage/json-editor";
import { formatJson, parseJsonText } from "~/lib/storage/json-text";
import { maxStorageKeyLength } from "~/lib/storage/schemas";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

type StorageSearch = { key?: string };

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/storage")({
  validateSearch: (search: Record<string, unknown>): StorageSearch => ({
    key: typeof search.key === "string" ? search.key : undefined,
  }),
  loader: ({ params, parentMatchPromise }) =>
    streamed(async () => {
      const project =
        (await parentMatchPromise).loaderData ??
        (await getProject({ data: { slug: params.projectSlug } }));
      const entries = await listStorageEntries({ data: { projectId: project.id } });
      return { entries };
    }),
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

type NewKey = { name: string; named: boolean };

function FormatButton({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const parsed = parseJsonText(text);
  const formatted = parsed.ok ? formatJson(parsed.value) : text;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Format JSON"
            disabled={formatted === text}
            onClick={() => onChange(formatted)}
          />
        }
      >
        <FlatBrushIcon />
      </TooltipTrigger>
      <TooltipContent>Format JSON</TooltipContent>
    </Tooltip>
  );
}

function WrapButton({ wrap, onChange }: { wrap: boolean; onChange: (wrap: boolean) => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={wrap ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label="Wrap lines"
            aria-pressed={wrap}
            onClick={() => onChange(!wrap)}
          />
        }
      >
        <AlignLeftIcon />
      </TooltipTrigger>
      <TooltipContent>{wrap ? "Don’t wrap lines" : "Wrap lines"}</TooltipContent>
    </Tooltip>
  );
}

function JsonEditor({
  text,
  onChange,
  onSave,
  label,
  wrap,
  disabled,
  autoFocus,
  placeholder,
  error,
}: {
  text: string;
  onChange: (text: string) => void;
  onSave: () => void;
  label: string;
  wrap: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  error?: string;
}) {
  return (
    <>
      <div
        className="flex min-h-0 grow flex-col"
        onKeyDown={(event) => {
          if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
          event.preventDefault();
          onSave();
        }}
      >
        <CodeInput
          variant="code"
          className="grow [&_.cm-editor]:max-h-none"
          value={text}
          onChange={onChange}
          extensions={wrap ? wrappedJsonExtensions : jsonExtensions}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-invalid={error !== undefined}
          aria-label={label}
        />
      </div>
      {error && <FieldError className="px-1">{error}</FieldError>}
    </>
  );
}

function StorageShell({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <Tray>
      <TrayHeader>
        <DatabaseBoldIcon />
        <TrayTitle>Storage</TrayTitle>
        <TrayDescription>Values the Storage node keeps between runs.</TrayDescription>
        {action}
      </TrayHeader>
      <TrayPanel className="grid h-[min(680px,calc(100dvh-210px))] min-h-[420px] grid-rows-[minmax(0,200px)_minmax(0,1fr)] md:h-[min(680px,calc(100dvh-227px))] md:grid-cols-[272px_minmax(0,1fr)] md:grid-rows-1">
        {children}
      </TrayPanel>
    </Tray>
  );
}

function KeyList({
  entries,
  selected,
  draft,
  draftError,
  onSelect,
  onDraftChange,
  onDraftCommit,
  onDraftCancel,
}: {
  entries: Entry[];
  selected: string | undefined;
  draft: NewKey | undefined;
  draftError: string | undefined;
  onSelect: (key: string) => void;
  onDraftChange: (name: string) => void;
  onDraftCommit: () => void;
  onDraftCancel: () => void;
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
        {draft &&
          (draft.named ? (
            <div
              aria-current="true"
              className="bg-surface-raised text-fg-primary mb-0.5 flex items-center gap-2 rounded-[8px] px-2.5 py-1.5"
            >
              <span className="min-w-0 grow truncate font-mono text-[12.5px]/5">{draft.name}</span>
              <Badge variant="outline">New</Badge>
            </div>
          ) : (
            <div className="mb-1">
              <Input
                autoFocus
                aria-label="New key name"
                placeholder="key_name"
                maxLength={maxStorageKeyLength}
                autoComplete="off"
                spellCheck={false}
                value={draft.name}
                aria-invalid={draftError !== undefined || undefined}
                className="font-mono md:text-[12.5px]/5"
                onChange={(event) => onDraftChange(event.target.value)}
                onBlur={() => !draft.name.trim() && onDraftCancel()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onDraftCommit();
                  }
                  if (event.key === "Escape") onDraftCancel();
                }}
              />
              {draftError && <FieldError className="px-1 pt-1">{draftError}</FieldError>}
            </div>
          ))}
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
  wrap,
  onWrapChange,
  onDeleted,
}: {
  project: Project;
  entry: Entry;
  wrap: boolean;
  onWrapChange: (wrap: boolean) => void;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const cache = useRef(new Map<string, StoredValue | null>());
  const [loaded, setLoaded] = useState<{ entryKey: string; value: StoredValue | null }>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, startSaving] = useTransition();
  const cacheKey = `${entry.key}:${entry.updatedAt}`;

  useEffect(() => {
    const cached = cache.current.get(cacheKey);
    if (cached !== undefined) {
      setLoaded({ entryKey: entry.key, value: cached });
      return;
    }
    let cancelled = false;
    getStorageEntry({ data: { projectId: project.id, key: entry.key } })
      .then((value) => {
        cache.current.set(cacheKey, value);
        if (!cancelled) setLoaded({ entryKey: entry.key, value });
      })
      .catch((error: unknown) => {
        if (!cancelled) notifyError("Couldn’t load the stored value", error);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, entry.key, project.id]);

  function setDraft(text: string | undefined) {
    setDrafts((current) => {
      const rest = Object.fromEntries(
        Object.entries(current).filter(([name]) => name !== entry.key),
      );
      return text === undefined ? rest : { ...rest, [entry.key]: text };
    });
  }

  const stored = loaded?.entryKey === entry.key ? loaded.value : undefined;
  const baseline = stored ? formatJson(stored.value) : "";
  const draft = drafts[entry.key];
  const text = draft ?? baseline;
  const parsed = parseJsonText(text);
  const dirty = draft !== undefined && draft !== baseline;
  const invalid = dirty && !parsed.ok;

  function save() {
    if (!dirty || !parsed.ok || saving) return;
    const { value } = parsed;
    startSaving(async () => {
      try {
        const { updatedAt } = await setStorageEntry({
          data: { projectId: project.id, key: entry.key, value },
        });
        const next = { key: entry.key, value, updatedAt };
        cache.current.set(`${entry.key}:${updatedAt}`, next);
        setLoaded({ entryKey: entry.key, value: next });
        setDraft(undefined);
        await router.invalidate();
        notifySuccess(`Saved ${entry.key}`);
      } catch (error) {
        notifyError("Couldn’t save the value", error);
      }
    });
  }

  async function remove() {
    try {
      await deleteStorageEntry({ data: { projectId: project.id, key: entry.key } });
      setDraft(undefined);
      onDeleted();
      await router.invalidate();
      notifySuccess(`Deleted ${entry.key}`);
    } catch (error) {
      notifyError("Couldn’t delete the stored value", error);
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="border-edge-row flex min-h-12 items-center gap-2.5 border-b-[0.5px] py-2 pr-2.5 pl-[18px]">
        <h3 className="text-fg-primary min-w-0 truncate font-mono text-[13px]/5 font-medium">
          {entry.key}
        </h3>
        {stored && <Badge variant="outline">{valueType(stored.value)}</Badge>}
        <span className="text-fg-tertiary ml-auto shrink-0 text-[12.5px]/[18px] max-sm:hidden">
          {dirty ? (
            "Unsaved changes"
          ) : (
            <>
              Updated <TimeAgo timestamp={entry.updatedAt} />
            </>
          )}
        </span>
        {stored && (
          <>
            <WrapButton wrap={wrap} onChange={onWrapChange} />
            <FormatButton text={text} onChange={setDraft} />
            <Tooltip>
              <TooltipTrigger render={<CodeBlockCopyButton value={text} size="icon-sm" />} />
              <TooltipContent>Copy value</TooltipContent>
            </Tooltip>
          </>
        )}
        {dirty && (
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={() => setDraft(undefined)}
            >
              Discard
            </Button>
            <Button size="sm" disabled={invalid || saving} onClick={save}>
              Save
            </Button>
          </>
        )}
        <Tooltip>
          <ConfirmDialog
            trigger={
              <TooltipTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${entry.key}`} />
                }
              >
                <TrashBinTrashIcon />
              </TooltipTrigger>
            }
            title={`Delete ${entry.key}?`}
            description="Workflows that read this key get an empty value until something sets it again."
            confirmLabel="Delete value"
            cancelLabel="Keep value"
            onConfirm={remove}
          />
          <TooltipContent>Delete key</TooltipContent>
        </Tooltip>
      </header>
      <div className="flex min-h-0 grow flex-col gap-2 p-3">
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
          <JsonEditor
            text={text}
            onChange={setDraft}
            onSave={save}
            label={`Value of ${entry.key}`}
            wrap={wrap}
            disabled={saving}
            error={invalid && !parsed.ok ? parsed.error : undefined}
          />
        )}
      </div>
    </section>
  );
}

function NewValuePane({
  project,
  draft,
  wrap,
  onWrapChange,
  onDiscard,
  onCreated,
}: {
  project: Project;
  draft: NewKey;
  wrap: boolean;
  onWrapChange: (wrap: boolean) => void;
  onDiscard: () => void;
  onCreated: (key: string) => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [saving, startSaving] = useTransition();
  const parsed = parseJsonText(text);
  const started = text.trim() !== "";
  const canSave = draft.named && parsed.ok && !saving;

  function create() {
    if (!canSave) return;
    const { value } = parsed;
    startSaving(async () => {
      try {
        await setStorageEntry({ data: { projectId: project.id, key: draft.name, value } });
        await router.invalidate();
        onCreated(draft.name);
        notifySuccess(`Added ${draft.name}`);
      } catch (error) {
        notifyError("Couldn’t add the key", error);
      }
    });
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-col">
      <header className="border-edge-row flex min-h-12 items-center gap-2.5 border-b-[0.5px] py-2 pr-2.5 pl-[18px]">
        <h3 className="text-fg-primary min-w-0 truncate font-mono text-[13px]/5 font-medium">
          {draft.named ? draft.name : "New key"}
        </h3>
        <Badge variant="outline">New</Badge>
        <div className="ml-auto flex items-center gap-2.5">
          {draft.named && (
            <>
              <WrapButton wrap={wrap} onChange={onWrapChange} />
              <FormatButton text={text} onChange={setText} />
            </>
          )}
          <Button variant="secondary" size="sm" disabled={saving} onClick={onDiscard}>
            Discard
          </Button>
          <Button size="sm" disabled={!canSave} onClick={create}>
            Add key
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 grow flex-col gap-2 p-3">
        {draft.named ? (
          <>
            <JsonEditor
              autoFocus
              text={text}
              onChange={setText}
              onSave={create}
              label={`Value of ${draft.name}`}
              wrap={wrap}
              disabled={saving}
              placeholder={'Any JSON, like {"count": 0}'}
              error={started && !parsed.ok ? parsed.error : undefined}
            />
            <p className="text-fg-tertiary px-1 text-[12.5px]/[18px] tracking-[-0.005em]">
              Text needs quotes, like "hello". Numbers, true, false, null, lists and objects work as
              they are.
            </p>
          </>
        ) : (
          <p className="text-fg-tertiary p-2 text-[13px]/5 tracking-[-0.005em]">
            Type a name for the key in the list and press Enter. Then add its value here.
          </p>
        )}
      </div>
    </section>
  );
}

function Storage({ project, entries }: { project: Project; entries: Entry[] }) {
  const { key } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [draft, setDraft] = useState<NewKey>();
  const [wrap, setWrap] = useState(false);
  const selected = draft ? undefined : (entries.find((entry) => entry.key === key) ?? entries[0]);
  const draftName = draft?.name.trim() ?? "";
  const draftError =
    draft && !draft.named && entries.some((entry) => entry.key === draftName)
      ? "That key already exists. Select it in the list to edit it."
      : undefined;

  function select(next: string | undefined) {
    setDraft(undefined);
    void navigate({ search: { key: next }, replace: true, resetScroll: false });
  }

  function startDraft() {
    setDraft((current) => current ?? { name: "", named: false });
  }

  function commitDraft() {
    if (!draftName || draftError) return;
    setDraft({ name: draftName, named: true });
  }

  const newKey = (
    <Button variant="secondary" size="sm" className="ml-auto" onClick={startDraft}>
      <AddIcon data-icon="inline-start" />
      New key
    </Button>
  );

  if (entries.length === 0 && !draft) {
    return (
      <Tray>
        <TrayHeader>
          <DatabaseBoldIcon />
          <TrayTitle>Storage</TrayTitle>
          <TrayDescription>Values the Storage node keeps between runs.</TrayDescription>
          {newKey}
        </TrayHeader>
        <TrayPanel>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <DatabaseIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing stored yet</EmptyTitle>
              <EmptyDescription>
                Add a key here, or let a Storage node in a workflow create one to keep a value such
                as a counter or the last id you processed.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </TrayPanel>
      </Tray>
    );
  }

  return (
    <StorageShell action={newKey}>
      <KeyList
        entries={entries}
        selected={selected?.key}
        draft={draft}
        draftError={draftError}
        onSelect={select}
        onDraftChange={(name) => setDraft({ name, named: false })}
        onDraftCommit={commitDraft}
        onDraftCancel={() => setDraft(undefined)}
      />
      {draft ? (
        <NewValuePane
          project={project}
          draft={draft}
          wrap={wrap}
          onWrapChange={setWrap}
          onDiscard={() => setDraft(undefined)}
          onCreated={select}
        />
      ) : (
        selected && (
          <ValuePane
            project={project}
            entry={selected}
            wrap={wrap}
            onWrapChange={setWrap}
            onDeleted={() => select(undefined)}
          />
        )
      )}
    </StorageShell>
  );
}

function ProjectStorage() {
  const { entries } = useStreamed(Route.useLoaderData());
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
