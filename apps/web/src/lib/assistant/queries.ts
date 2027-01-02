import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import { getAssistantConversation, listAssistantConversations } from "./functions";

const historyKey = "assistant-conversations";
const conversationKey = "assistant-conversation";

type HistoryPage = Awaited<ReturnType<typeof listAssistantConversations>>;
type HistoryEntry = HistoryPage["conversations"][number];
type HistoryData = InfiniteData<HistoryPage, number>;

export const historyFilter = { queryKey: [historyKey] };

export function historyOptions(term: string) {
  return infiniteQueryOptions({
    queryKey: [historyKey, term],
    queryFn: ({ pageParam }) =>
      listAssistantConversations({ data: { search: term, offset: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.hasMore
        ? pages.reduce((total, page) => total + page.conversations.length, 0)
        : undefined,
  });
}

export function conversationOptions(conversationId: string) {
  return queryOptions({
    queryKey: [conversationKey, conversationId],
    queryFn: () => getAssistantConversation({ data: { conversationId } }),
  });
}

function changeHistory(
  queryClient: QueryClient,
  change: (conversations: HistoryEntry[], pageIndex: number) => HistoryEntry[],
) {
  queryClient.setQueriesData<HistoryData>(historyFilter, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page, index) => ({
            ...page,
            conversations: change(page.conversations, index),
          })),
        }
      : data,
  );
}

export function snapshotHistory(queryClient: QueryClient) {
  return queryClient.getQueriesData<HistoryData>(historyFilter);
}

export function restoreHistory(
  queryClient: QueryClient,
  snapshot: ReturnType<typeof snapshotHistory>,
) {
  for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
}

export function dropFromHistory(queryClient: QueryClient, conversationId: string) {
  changeHistory(queryClient, (conversations) =>
    conversations.filter((conversation) => conversation.id !== conversationId),
  );
}

export function raiseInHistory(queryClient: QueryClient, entry: HistoryEntry) {
  queryClient.setQueryData(historyOptions("").queryKey, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page, index) => ({
            ...page,
            conversations: [
              ...(index === 0 ? [entry] : []),
              ...page.conversations.filter((conversation) => conversation.id !== entry.id),
            ],
          })),
        }
      : data,
  );
}
