import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useEffect, useRef, useState } from "react";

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
  directoryInputOf,
  directoryQueryMaxLength,
  directoryQueryOptions,
} from "~/lib/templates/directory-query";
import type { listDirectory } from "~/lib/templates/functions";

import { categoryLabelOf, pluginOf, templateCategories, uniquePlugins } from "./template-meta";

type DirectoryPage = Awaited<ReturnType<typeof listDirectory>>;
type DirectoryItem = DirectoryPage["items"][number];
type DirectoryStatus = DirectoryPage["status"];

function TemplateCard({ item }: { item: DirectoryItem }) {
  const pluginsNeeded = uniquePlugins(item.requirements);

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
          <PluginStack
            plugins={pluginsNeeded.map((plugin) => pluginOf(plugin.plugin))}
            className="grow"
          />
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

const searchDelayMs = 350;

function sameSearch(a?: string, b?: string) {
  return (a ?? "").trim() === (b ?? "").trim();
}

export function TemplateBrowse({
  initialPage,
  initialInput,
  pending = false,
  query,
  category,
  onCategoryChange,
  onQueryChange,
}: {
  initialPage?: DirectoryPage;
  initialInput?: { category?: string; query?: string };
  pending?: boolean;
  query?: string;
  category?: string;
  onCategoryChange: (category: string) => void;
  onQueryChange: (query: string) => void;
}) {
  const [draft, setDraft] = useState(query ?? "");
  const debouncedDraft = useDebouncedValue(draft, searchDelayMs);
  const writtenQuery = useRef(query ?? "");
  const queryChange = useRef(onQueryChange);
  const sentinel = useRef<HTMLDivElement>(null);
  const input = directoryInputOf({ category, q: debouncedDraft });
  const initialMatches =
    initialPage !== undefined &&
    initialInput !== undefined &&
    initialInput.category === input.category &&
    initialInput.query === input.query;

  const {
    data,
    hasNextPage,
    isError,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    isPlaceholderData,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    ...directoryQueryOptions(input.category, input.query),
    initialData: initialMatches ? { pages: [initialPage], pageParams: [undefined] } : undefined,
    placeholderData: keepPreviousData,
    enabled: !pending,
  });
  const page = data?.pages[0];
  const status: DirectoryStatus | undefined = page?.status;
  const items = data?.pages.flatMap((entry) => entry.items) ?? [];
  const searching = isPlaceholderData || !sameSearch(draft, debouncedDraft);
  const canAutoLoad =
    hasNextPage && !isFetchingNextPage && !isFetchNextPageError && !isPlaceholderData;

  useEffect(() => {
    queryChange.current = onQueryChange;
  });

  useEffect(() => {
    if (sameSearch(debouncedDraft, writtenQuery.current)) return;
    writtenQuery.current = debouncedDraft;
    queryChange.current(debouncedDraft);
  }, [debouncedDraft]);

  useEffect(() => {
    if (sameSearch(query, writtenQuery.current)) return;
    writtenQuery.current = query ?? "";
    setDraft(query ?? "");
  }, [query]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !canAutoLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [canAutoLoad, fetchNextPage, items.length]);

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
      {!page && isError ? (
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
      {!page && !isError ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-44 rounded-[21px]" />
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
        <Empty
          aria-busy={searching}
          className={cn("transition-opacity duration-150", searching && "opacity-60")}
        >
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
        <div
          aria-busy={searching}
          className={cn(
            "grid gap-3 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3",
            searching && "opacity-60",
          )}
        >
          {items.map((item) => (
            <TemplateCard key={item.token} item={item} />
          ))}
        </div>
      ) : null}
      {hasNextPage && !isFetchNextPageError ? (
        <div ref={sentinel} aria-hidden className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-44 rounded-[21px]" />
          ))}
        </div>
      ) : null}
      {isFetchNextPageError ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-fg-secondary">More templates could not be loaded.</span>
          <Button
            variant="secondary"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
