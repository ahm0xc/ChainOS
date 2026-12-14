import { defineHandler } from "hamur/server";

import { handleWebhook } from "../runner/webhook";

const hookMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: [...hookMethods].join(", ") } });
}

export const liveHook = defineHandler({
  route: "/api/hooks/:token",
  method: "*",
  raw: true,
  handler: ({ token }: { token: string }, { event }) =>
    hookMethods.has(event.request.method)
      ? handleWebhook(event.request, token, "live")
      : methodNotAllowed(),
});

export const testHook = defineHandler({
  route: "/api/hooks/test/:token",
  method: "*",
  raw: true,
  handler: ({ token }: { token: string }, { event }) =>
    hookMethods.has(event.request.method)
      ? handleWebhook(event.request, token, "test")
      : methodNotAllowed(),
});
