import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, useTransition } from "react";

import { PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { Skeleton } from "~/components/ui/skeleton";
import { listDirectory } from "~/lib/templates/functions";

import {
  categoryLabelOf,
  importCountLabel,
  isTemplateCategory,
  pluginOf,
  templateCategories,
} from "./template-meta";

type DirectoryPage = Awaited<ReturnType<typeof listDirectory>>;
type DirectoryItem = DirectoryPage["items"][number];
type DirectoryStatus = DirectoryPage["status"];

function uniquePlugins(item: DirectoryItem) {
  const seen = new Set<string>();
  return item.requirements.plugins.filter((plugin) => {
    if (seen.has(plugin.plugin)) return false;
    seen.add(plugin.plugin);
    return true;
  });
}

function TemplateCard({ item }: { item: DirectoryItem }) {
  const pluginsNeeded = uniquePlugins(item);
  const category = categoryLabelOf(item.category);

  return (
    <Link
      to="/templates/browse/$token"
      params={{ token: item.token }}
      className="focus-visible:outline-ring rounded-[10px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <Card size="sm" className="h-full gap-3 px-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {item.name}
          </span>
          <p className="text-fg-tertiary line-clamp-2 text-[12.5px]/[18px] tracking-[-0.005em]">
            {item.summary}
          </p>
          <p className="text-fg-muted text-[12px]/4">
            by {item.creatorName}
            {category ? ` · ${category}` : ""}
            {` · ${importCountLabel(item.importCount)}`}
          </p>
        </div>
        {pluginsNeeded.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {pluginsNeeded.map((plugin) => (
              <PluginLogo
                key={plugin.plugin}
                plugin={pluginOf(plugin.plugin)}
                className="size-7 rounded-[7px]"
              />
            ))}
          </div>
        ) : null}
      </Card>
    </Link>
  );
}

export function TemplateBrowse({
  page,
  category,
  query,
  onCategoryChange,
  onQueryChange,
}: {
  page?: DirectoryPage;
  category?: string;
  query?: string;
  onCategoryChange: (category: string) => void;
  onQueryChange: (query: string) => void;
}) {
  const [extra, setExtra] = useState<DirectoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(page?.nextCursor ?? null);
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState(query ?? "");
  const queryTimer = useRef<number>(0);
  const items = [...(page?.items ?? []), ...extra];
  const nextCursor = extra.length > 0 ? cursor : (page?.nextCursor ?? null);
  const status: DirectoryStatus | undefined = page?.status;

  useEffect(() => {
    setExtra([]);
    setCursor(page?.nextCursor ?? null);
  }, [page, category, query]);

  useEffect(() => {
    setDraft(query ?? "");
  }, [query]);

  useEffect(() => {
    return () => window.clearTimeout(queryTimer.current);
  }, []);

  function loadMore() {
    if (!nextCursor) return;
    startTransition(async () => {
      const next = await listDirectory({
        data: {
          category: category && isTemplateCategory(category) ? category : undefined,
          query: query || undefined,
          cursor: nextCursor,
        },
      });
      setExtra((current) => [...current, ...next.items]);
      setCursor(next.nextCursor);
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <InputGroup className="w-full sm:w-64">
          <InputGroupAddon>
            <MagnifierIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search templates"
            placeholder="Search templates"
            value={draft}
            autoComplete="off"
            onChange={(event) => {
              const value = event.target.value;
              setDraft(value);
              window.clearTimeout(queryTimer.current);
              queryTimer.current = window.setTimeout(() => onQueryChange(value), 200);
            }}
          />
        </InputGroup>
        <NativeSelect
          aria-label="Category"
          value={category ?? "all"}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          <NativeSelectOption value="all">All categories</NativeSelectOption>
          {templateCategories.map((item) => (
            <NativeSelectOption key={item} value={item}>
              {categoryLabelOf(item)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {!page ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-32 rounded-[10px]" />
          ))}
        </div>
      ) : null}
      {page && status === "off" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Widget2BoldIcon />
            </EmptyMedia>
            <EmptyTitle>The directory is turned off</EmptyTitle>
            <EmptyDescription>
              This instance does not contact ChainOS Cloud for templates. Share links and template
              files still work.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {page && status === "unreachable" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Widget2BoldIcon />
            </EmptyMedia>
            <EmptyTitle>The directory could not be reached</EmptyTitle>
            <EmptyDescription>
              Browse needs ChainOS Cloud. Share links, your templates and template files still work.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {page && status === "ok" && items.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Widget2BoldIcon />
            </EmptyMedia>
            <EmptyTitle>
              {query || (category && category !== "all")
                ? "No templates match"
                : "No templates in the directory yet"}
            </EmptyTitle>
            <EmptyDescription>
              {query || (category && category !== "all")
                ? "Try a shorter search, or another category."
                : "Reviewed templates appear here after the ChainOS team approves them."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {items.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <TemplateCard key={item.token} item={item} />
          ))}
        </div>
      ) : null}
      {nextCursor ? (
        <div>
          <Button variant="secondary" disabled={pending} onClick={loadMore}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}
