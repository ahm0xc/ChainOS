import { TrashBinMinimalisticIcon } from "@solar-icons/react/outline/trash-bin-minimalistic";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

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
import { deleteAssistantConversation, listAssistantConversations } from "~/lib/assistant/functions";

const historyKey = "assistant-conversations";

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
  const history = useInfiniteQuery({
    queryKey: [historyKey, term],
    queryFn: ({ pageParam }) =>
      listAssistantConversations({ data: { search: term, offset: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.hasMore
        ? pages.reduce((total, page) => total + page.conversations.length, 0)
        : undefined,
    staleTime: 0,
    gcTime: 0,
  });
  const conversations = history.data?.pages.flatMap((page) => page.conversations) ?? [];

  async function remove(conversationId: string) {
    try {
      await deleteAssistantConversation({ data: { conversationId } });
      onDeleted(conversationId);
      await queryClient.invalidateQueries({ queryKey: [historyKey] });
    } catch (error) {
      notifyError("Couldn’t delete the conversation", error);
    }
  }

  return (
    <Command shouldFilter={false}>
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
                    void remove(conversation.id);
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
