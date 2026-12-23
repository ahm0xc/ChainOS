import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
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
import { avatarUrlOf } from "~/lib/account/avatar";
import { listDirectory } from "~/lib/templates/functions";

import {
  categoryLabelOf,
  isTemplateCategory,
  pluginOf,
  templateCategories,
  uniquePlugins,
} from "./template-meta";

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
  const [draft, setDraft] = useState(query ?? "");
  const queryTimer = useRef<number>(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const status: DirectoryStatus | undefined = page?.status;
  const filter = category && isTemplateCategory(category) ? category : undefined;

  const { data, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } =
    useInfiniteQuery({
      queryKey: ["template-directory", filter, query, status, page?.nextCursor],
      queryFn: async ({ pageParam }) => {
        const next = await listDirectory({
          data: { category: filter, query: query || undefined, cursor: pageParam },
        });
        if (next.status !== "ok") throw new Error("The template directory could not be reached.");
        return next;
      },
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      initialData: page ? { pages: [page], pageParams: [undefined] } : undefined,
      enabled: false,
      staleTime: Number.POSITIVE_INFINITY,
      retry: 1,
    });
  const items = data?.pages.flatMap((entry) => entry.items) ?? [];
  const canAutoLoad = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;

  useEffect(() => {
    setDraft(query ?? "");
  }, [query]);

  useEffect(() => {
    return () => window.clearTimeout(queryTimer.current);
  }, []);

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
