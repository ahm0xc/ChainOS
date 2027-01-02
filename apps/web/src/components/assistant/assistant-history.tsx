import { TrashBinMinimalisticIcon } from "@solar-icons/react/outline/trash-bin-minimalistic";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { notifyError } from "~/components/app/notify";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import { deleteAssistantConversation } from "~/lib/assistant/functions";
import {
  conversationOptions,
  dropFromHistory,
  historyFilter,
  historyOptions,
  restoreHistory,
  snapshotHistory,
} from "~/lib/assistant/queries";

const deleteKey = ["assistant-conversation-delete"];
const prefetchDelayMs = 100;
const prefetchFreshMs = 30_000;

function HistoryList({
  currentId,
  onPick,
  onDeleted,
}: {
  currentId: string | null;
  onPick: (conversationId: string) => void;
  onDeleted: (conversationId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim(), 200);
  const prefetch = useRef<number | undefined>(undefined);
  const history = useInfiniteQuery({ ...historyOptions(term), placeholderData: keepPreviousData });
  const conversations = history.data?.pages.flatMap((page) => page.conversations) ?? [];

  useEffect(() => () => window.clearTimeout(prefetch.current), []);

  const remove = useMutation({
    mutationKey: deleteKey,
    mutationFn: (conversationId: string) =>
      deleteAssistantConversation({ data: { conversationId } }),
    onMutate: async (conversationId) => {
      await queryClient.cancelQueries(historyFilter);
      const snapshot = snapshotHistory(queryClient);
      dropFromHistory(queryClient, conversationId);
      return { snapshot };
    },
    onError: (error, _conversationId, context) => {
      if (context) restoreHistory(queryClient, context.snapshot);
      notifyError("Couldn’t delete the conversation", error);
    },
    onSuccess: (_result, conversationId) => {
      onDeleted(conversationId);
      queryClient.removeQueries(conversationOptions(conversationId));
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: deleteKey }) > 1) return;
      return queryClient.invalidateQueries(historyFilter);
    },
  });

  function warm(conversationId: string) {
    window.clearTimeout(prefetch.current);
    if (!conversationId) return;
    prefetch.current = window.setTimeout(() => {
      void queryClient.prefetchQuery({
        ...conversationOptions(conversationId),
        staleTime: prefetchFreshMs,
      });
    }, prefetchDelayMs);
  }

  return (
    <Command shouldFilter={false} onValueChange={warm}>
      <CommandInput
        autoFocus
        placeholder="Search conversations by title"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList
        className="h-80 max-h-[60dvh]"
        onScroll={(event) => {
          const list = event.currentTarget;
          const nearEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
          if (nearEnd && history.hasNextPage && !history.isFetchingNextPage) {
            void history.fetchNextPage();
          }
        }}
      >
        {history.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : (
          <CommandEmpty>
            {term ? "No conversation has that in its title." : "No conversations yet."}
          </CommandEmpty>
        )}
        {conversations.length > 0 ? (
          <CommandGroup heading={term ? "Matches" : "Recent"}>
            {conversations.map((conversation) => (
              <CommandItem
                key={conversation.id}
                value={conversation.id}
                data-checked={conversation.id === currentId}
                className="group/history"
                onSelect={() => onPick(conversation.id)}
              >
                <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
                <span className="text-fg-muted shrink-0 text-[12px]/4 group-hover/history:hidden group-data-[selected=true]/history:hidden">
                  <TimeAgo timestamp={conversation.updatedAt} />
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Delete ${conversation.title}`}
                  className="hidden shrink-0 group-hover/history:flex group-data-[selected=true]/history:flex"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    remove.mutate(conversation.id);
                  }}
                >
                  <TrashBinMinimalisticIcon />
                </Button>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {history.isFetchingNextPage ? (
          <div className="flex justify-center py-2">
            <Spinner />
          </div>
        ) : null}
      </CommandList>
    </Command>
  );
}

export function AssistantHistory({
  open,
  onOpenChange,
  currentId,
  onPick,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentId: string | null;
  onPick: (conversationId: string) => void;
  onDeleted: (conversationId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Conversation history</DialogTitle>
        <DialogDescription className="sr-only">
          Search your assistant conversations from the last 30 days and open one.
        </DialogDescription>
        <HistoryList
          currentId={currentId}
          onPick={(conversationId) => {
            onPick(conversationId);
            onOpenChange(false);
          }}
          onDeleted={onDeleted}
        />
      </DialogContent>
    </Dialog>
  );
}
