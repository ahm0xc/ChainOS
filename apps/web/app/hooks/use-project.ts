import { useAsyncData, useRoute } from "@hamur/adapter-react";

import { useLoaded } from "#app/hooks/use-loaded";
import { getProject } from "#server";

export function useProject() {
  const slug = String(useRoute().params.projectSlug);
  return useLoaded(useAsyncData(getProject, () => ({ slug })));
}
