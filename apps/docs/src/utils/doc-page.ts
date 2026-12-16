import { notFound, useAsyncData, useRoute } from "@hamur/adapter-react";
import { queryCollection } from "@hamur/content/query";

export function useDocPage() {
  const path = useRoute().path.replace(/(.)\/$/, "$1");
  const { data, error, status } = useAsyncData(`docs:${path}`, () =>
    queryCollection("docs").path(path).first(),
  );
  if (error) throw error;
  if (status !== "success") return undefined;
  if (!data) notFound(`Page not found: ${path}`);
  return data;
}
