import { useRouter } from "@hamur/adapter-react";
import { useState } from "react";

import { notifyError } from "#app/components/app/notify";
import { createWorkflow } from "#server";

export function useCreateWorkflow() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function create(projectId: string, name?: string) {
    setPending(true);
    try {
      const created = await createWorkflow({ projectId, name });
      await router.navigate(`/p/${created.projectSlug}/${created.id}`);
      return true;
    } catch (error) {
      notifyError("Couldn’t create the workflow", error);
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, create };
}
