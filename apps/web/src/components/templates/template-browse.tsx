import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { Link } from "~/components/app/link";
import { PluginStack } from "~/components/app/plugin-stack";
import { UserAvatar } from "~/components/app/user-avatar";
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
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import { avatarUrlOf } from "~/lib/account/avatar";
import {
  directoryIndexQueryOptions,
  directoryInputOf,
  directoryQueryMaxLength,
} from "~/lib/templates/directory-query";
import {
  directoryHaystackOf,
  directorySearchTermsOf,
  matchesDirectoryTerms,
} from "~/lib/templates/directory-search";
import type { getDirectoryIndex } from "~/lib/templates/functions";

import { categoryLabelOf, pluginOf, templateCategories } from "./template-meta";

type DirectoryIndex = Awaited<ReturnType<typeof getDirectoryIndex>>;
type DirectoryItem = DirectoryIndex["items"][number];
type DirectoryStatus = DirectoryIndex["status"];

function TemplateCard({ item }: { item: DirectoryItem }) {
  return (
    <Link
      to="/templates/browse/$token"
      params={{ token: item.token }}
      className="focus-visible:outline-ring rounded-[21px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <Card
        size="sm"
        className="bg-surface-canvas h-full min-h-44 justify-between gap-3 rounded-[21px] px-3.5 shadow-none"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-fg-primary line-clamp-2 text-[17px]/6 font-medium tracking-[-0.01em]">
            {item.name}
          </span>
          <p className="text-fg-tertiary line-clamp-2 text-[12.5px]/[18px] tracking-[-0.005em]">
            {item.summary}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <PluginStack plugins={item.plugins.map((plugin) => pluginOf(plugin))} className="grow" />
          <UserAvatar
            name={item.creatorName}
            src={avatarUrlOf({ id: item.creatorId, image: item.creatorImage })}
            size="sm"
            className="ml-auto"
          />
        </div>
      </Card>
    </Link>
  );
}

const urlDelayMs = 300;
const revealStep = 30;

function sameSearch(a?: string, b?: string) {
  return (a ?? "").trim() === (b ?? "").trim();
}

export function TemplateBrowse({
  initialIndex,
  pending = false,
  query,
  category,
  onCategoryChange,
  onQueryChange,
}: {
  initialIndex?: DirectoryIndex;
  pending?: boolean;
  query?: string;
  category?: string;
  onCategoryChange: (category: string) => void;
  onQueryChange: (query: string) => void;
}) {
  const [draft, setDraft] = useState(query ?? "");
  const urlQuery = useDebouncedValue(draft, urlDelayMs);
  const deferredDraft = useDeferredValue(draft);
  const writtenQuery = useRef(query ?? "");
  const queryChange = useRef(onQueryChange);
  const sentinel = useRef<HTMLDivElement>(null);
  const input = directoryInputOf({ category, q: deferredDraft });
  const filterKey = `${input.category ?? ""}\n${input.query ?? ""}`;
  const [revealed, setRevealed] = useState({ key: filterKey, count: revealStep });
  const revealedCount = revealed.key === filterKey ? revealed.count : revealStep;

  const { data, isError, isFetching, refetch } = useQuery({
    ...directoryIndexQueryOptions(),
    initialData: initialIndex,
    enabled: !pending,
  });
  const status: DirectoryStatus | undefined = data?.status;
  const searchable = useMemo(
    () => (data?.items ?? []).map((item) => ({ item, haystack: directoryHaystackOf(item) })),
    [data],
  );
  const matches = useMemo(() => {
    const terms = directorySearchTermsOf(input.query);
    return searchable
      .filter(
        (entry) =>
          (!input.category || entry.item.category === input.category) &&
          matchesDirectoryTerms(entry.haystack, terms),
      )
      .map((entry) => entry.item);
  }, [searchable, input.category, input.query]);
  const items = matches.slice(0, revealedCount);
  const hasMore = matches.length > revealedCount;

  useEffect(() => {
    queryChange.current = onQueryChange;
  });

  useEffect(() => {
    if (sameSearch(urlQuery, writtenQuery.current)) return;
    writtenQuery.current = urlQuery;
    queryChange.current(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (sameSearch(query, writtenQuery.current)) return;
    writtenQuery.current = query ?? "";
    setDraft(query ?? "");
  }, [query]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setRevealed({ key: filterKey, count: revealedCount + revealStep });
      },
      { rootMargin: "600px 0px", scrollMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, filterKey, revealedCount]);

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
            maxLength={directoryQueryMaxLength}
            disabled={pending}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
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
      {!data && isError ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Widget2BoldIcon />
            </EmptyMedia>
            <EmptyTitle>Templates could not be loaded</EmptyTitle>
            <EmptyDescription>Check your connection and try again.</EmptyDescription>
          </EmptyHeader>
          <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>
            Try again
          </Button>
        </Empty>
      ) : null}
      {!data && !isError ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-44 rounded-[21px]" />
          ))}
        </div>
      ) : null}
      {status === "off" ? (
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
      {status === "unreachable" ? (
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
      {status === "ok" && items.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Widget2BoldIcon />
            </EmptyMedia>
            <EmptyTitle>
              {input.query || (category && category !== "all")
                ? "No templates match"
                : "No templates in the directory yet"}
            </EmptyTitle>
            <EmptyDescription>
              {input.query || (category && category !== "all")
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
      {hasMore ? <div ref={sentinel} aria-hidden className="h-px" /> : null}
    </div>
  );
}
