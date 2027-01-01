import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";

import type { ContextItem } from "~/lib/assistant/types";
import { viewingOf } from "~/lib/assistant/viewing";

export function useViewingContext() {
  const json = useRouterState({ select: (state) => JSON.stringify(viewingOf(state.matches)) });
  return useMemo(() => JSON.parse(json) as ContextItem[], [json]);
}
