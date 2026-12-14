import { useHead } from "@hamur/adapter-react";

import { NotFound } from "#app/components/app/not-found";

export default function RunNotFound() {
  useHead({ title: "Run · Workflow · Chainos" });
  return <NotFound />;
}
