import { useHead } from "@hamur/adapter-react";

import { NotFound } from "#app/components/app/not-found";

export default function WorkflowNotFound() {
  useHead({ title: "Workflow · Chainos" });
  return <NotFound />;
}
