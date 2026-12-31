import { createFileRoute } from "@tanstack/react-router";

import { fileSchemaResponse } from "~/lib/templates/json-schema";

export const Route = createFileRoute("/schema/template/v1.json")({
  server: {
    handlers: {
      GET: () => fileSchemaResponse("template"),
    },
  },
});
