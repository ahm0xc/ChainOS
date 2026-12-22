import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { notifyError } from "~/components/app/notify";
import { createWorkflow } from "~/lib/workflows/functions";

export function useCreateWorkflow() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function create(projectId: string, name?: string) {
    setPending(true);
    let succeeded = false;
    try {
      const created = await createWorkflow({ data: { projectId, name } });
      await router.navigate({
        to: "/p/$projectSlug/$workflowId",
        params: {
          projectSlug: created.projectSlug,
          workflowId: created.id,
        },
      });
      succeeded = true;
    } catch (error) {
      notifyError("Couldn’t create the workflow", error);
    }
    setPending(false);
    return succeeded;
  }

  return { pending, create };
}
