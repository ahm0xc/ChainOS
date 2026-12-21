import { useMatches, useRouter } from "@tanstack/react-router";
import { Suspense } from "react";

// A pending layout replaces everything below it, so its own skeleton would hide
// the page being opened. This renders the pending component of the route below
// `from`, which lets a layout show its frame with the right page skeleton inside.
export function PendingOutlet({ from }: { from: string }) {
  const router = useRouter();
  const childRouteId = useMatches({
    select: (matches) => {
      const index = matches.findIndex((match) => match.routeId === from);
      return index < 0 ? undefined : matches[index + 1]?.routeId;
    },
  });
  if (!childRouteId) return null;
  const Pending = router.routesById[childRouteId].options.pendingComponent;
  if (!Pending) return null;
  return (
    <Suspense fallback={null}>
      <Pending />
    </Suspense>
  );
}
