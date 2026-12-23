import { queryOptions } from "@tanstack/react-query";

import { isTemplateCategory } from "./categories";
import { getDirectoryIndex } from "./functions";

export const directoryQueryMaxLength = 160;

export function directoryInputOf(search: { category?: unknown; q?: unknown }) {
  const query = typeof search.q === "string" ? search.q.trim() : "";
  return {
    category: isTemplateCategory(search.category) ? search.category : undefined,
    query: query ? query.slice(0, directoryQueryMaxLength) : undefined,
  };
}

export function directoryIndexQueryOptions() {
  return queryOptions({
    queryKey: ["template-directory"],
    queryFn: () => getDirectoryIndex(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
}
