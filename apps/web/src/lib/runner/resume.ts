import type { JsonValue } from "@repo/engine/graph";
import { formFieldSchema } from "@repo/engine/plugins";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { env } from "~/env";
import { db } from "~/lib/db";
import { run } from "~/lib/db/schema";

import { fieldsOf, valuesPayload } from "./form";
import type { FormPage, SubmitOutcome } from "./form";
import { resumeClaimOf, resumeRun, waitOf } from "./waits";
import { inboundHeadersOf, parseBody, readLimited, reply } from "./webhook";

const formFields = z.array(formFieldSchema).catch([]);

async function waitingRunOf(token: string) {
  const claim = resumeClaimOf(token);
  if (!claim) return null;
  const wait = await waitOf(claim.runId);
  return wait && wait.turn === claim.turn ? { runId: claim.runId, ...wait } : null;
}

async function runExists(token: string) {
  const claim = resumeClaimOf(token);
  if (!claim) return false;
  const [found] = await db.select({ id: run.id }).from(run).where(eq(run.id, claim.runId));
  return Boolean(found);
}

export async function handleResumeWebhook(request: Request, token: string) {
  const found = await waitingRunOf(token);
  if (!found) {
    return (await runExists(token))
      ? reply(409, { error: "This run is not waiting to be resumed." })
      : reply(404, { error: "No run is waiting at this address." });
  }
  if (found.wait.kind !== "webhook") {
    return reply(409, { error: "This run is not waiting for a webhook call." });
  }
  const { method } = found.wait;
  if (method !== "ANY" && method !== request.method) {
    return reply(405, { error: `This run only resumes on ${method} requests.` }, { Allow: method });
  }
  const text = await readLimited(request, env.WEBHOOK_BODY_LIMIT_KB * 1024);
  if (text === null) {
    return reply(413, {
      error: `The request body is larger than ${env.WEBHOOK_BODY_LIMIT_KB} KB.`,
    });
  }
  const url = new URL(request.url);
  const data: JsonValue = {
    method: request.method,
    headers: inboundHeadersOf(request),
    query: Object.fromEntries(url.searchParams.entries()),
    body: parseBody(text, request.headers.get("content-type") ?? ""),
  };
  if (!(await resumeRun(found.runId, { resumedBy: "webhook", data }, found.turn))) {
    return reply(409, { error: "This run is not waiting to be resumed." });
  }
  return reply(202, { runId: found.runId, resumed: true });
}

async function resumeFormOf(token: string) {
  const found = await waitingRunOf(token);
  if (!found || found.wait.kind !== "form") return null;
  const { form } = found.wait;
  const page: FormPage = {
    title: form.title.trim() || "Continue the workflow",
    description: form.description,
    fields: fieldsOf({ fields: formFields.parse(form.fields) }),
    completionTitle: form.completionTitle.trim() || "Thank you",
    completionMessage: form.completionMessage,
    redirectUrl: "",
  };
  return { runId: found.runId, turn: found.turn, page };
}

export async function resumeFormPageOf(token: string): Promise<FormPage | null> {
  return (await resumeFormOf(token))?.page ?? null;
}

export async function submitResumeForm(
  token: string,
  values: Record<string, unknown>,
): Promise<SubmitOutcome> {
  const gone: SubmitOutcome = {
    ok: false,
    status: 404,
    error: "This form is no longer waiting for a response.",
    fieldErrors: {},
  };
  const found = await resumeFormOf(token);
  if (!found) return gone;

  if (JSON.stringify(values).length > env.WEBHOOK_BODY_LIMIT_KB * 1024) {
    return {
      ok: false,
      status: 413,
      error: `The submission is larger than ${env.WEBHOOK_BODY_LIMIT_KB} KB.`,
      fieldErrors: {},
    };
  }
  const fieldErrors: Record<string, string> = {};
  const data = valuesPayload(found.page.fields, values, fieldErrors);
  if (!data) return { ok: false, status: 400, error: "Some fields need a value.", fieldErrors };
  if (!(await resumeRun(found.runId, { resumedBy: "form", data }, found.turn))) return gone;

  return {
    ok: true,
    completionTitle: found.page.completionTitle,
    completionMessage: found.page.completionMessage,
    redirectUrl: "",
  };
}
