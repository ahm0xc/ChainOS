import { Badge } from "#app/components/ui/badge";

export function WorkflowStateBadge({
  isActive,
  isPublished,
}: {
  isActive: boolean;
  isPublished: boolean;
}) {
  if (isActive) return <Badge variant="success">Active</Badge>;
  if (isPublished) return <Badge variant="secondary">Published, off</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}
