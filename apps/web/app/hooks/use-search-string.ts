import { useRoute } from "@hamur/adapter-react";

export function useSearchString() {
  const { fullPath } = useRoute();
  const start = fullPath.indexOf("?");
  return start === -1 ? "" : fullPath.slice(start).split("#")[0]!;
}
