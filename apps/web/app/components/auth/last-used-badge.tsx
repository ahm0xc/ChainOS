import { Badge } from "#app/components/ui/badge";

function LastUsedBadge() {
  return (
    <Badge
      variant="secondary"
      className="pointer-events-none absolute -top-2 -right-2 z-10 h-[18px] rounded-[5px] px-1.5"
    >
      Last used
    </Badge>
  );
}

export { LastUsedBadge };
