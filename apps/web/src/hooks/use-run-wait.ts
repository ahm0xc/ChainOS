import { useQuery } from "@tanstack/react-query";

import type { RunStatus } from "~/lib/db/schema";
import { getRunWait } from "~/lib/runs/functions";

export type RunWait = NonNullable<Awaited<ReturnType<typeof getRunWait>>>;

export function useRunWait(runId: string | null, status: RunStatus | undefined) {
  const waiting = runId !== null && status === "waiting";
  const query = useQuery({
    queryKey: ["run-wait", runId],
    queryFn: () => getRunWait({ data: { runId: runId! } }),
    enabled: waiting,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return waiting ? (query.data ?? null) : null;
}
