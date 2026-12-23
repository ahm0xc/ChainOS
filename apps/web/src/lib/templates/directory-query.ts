import { infiniteQueryOptions } from "@tanstack/react-query";

import type { TemplateCategory } from "./categories";
import { isTemplateCategory } from "./categories";
import { listDirectory } from "./functions";

export const directoryQueryMaxLength = 160;

export function directoryInputOf(search: { category?: unknown; q?: unknown }) {
  const query = typeof search.q === "string" ? search.q.trim() : "";
  return {
    category: isTemplateCategory(search.category) ? search.category : undefined,
    query: query ? query.slice(0, directoryQueryMaxLength) : undefined,
  };
}

export function directoryQueryOptions(category?: TemplateCategory, query?: string) {
  return infiniteQueryOptions({
    queryKey: ["template-directory", category ?? null, query ?? null],
    queryFn: async ({ pageParam }) => {
      const next = await listDirectory({ data: { category, query, cursor: pageParam } });
      if (pageParam && next.status !== "ok") {
        throw new Error("The template directory could not be reached.");
      }
      return next;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
}
