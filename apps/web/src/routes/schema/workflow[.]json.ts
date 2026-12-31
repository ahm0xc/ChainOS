import { createFileRoute } from "@tanstack/react-router";

import { latestFileSchemaRedirect } from "~/lib/templates/json-schema";

export const Route = createFileRoute("/schema/workflow.json")({
  server: {
    handlers: {
      GET: () => latestFileSchemaRedirect("workflow"),
    },
  },
});
