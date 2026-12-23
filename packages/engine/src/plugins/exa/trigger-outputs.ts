import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { groundingOutput, resultFields } from "./outputs.ts";
import { websetItemOutput, websetSearchOutput, websetSummaryOutput } from "./websets.ts";

export const websetEvents = [
  "webset.item.created",
  "webset.item.enriched",
  "webset.idle",
  "webset.search.completed",
] as const;

export type WebsetEvent = (typeof websetEvents)[number];

const eventIdOutput = out.nullable(
  out.string(
    "The ID of the event. Exa sends it again when it retries a delivery, so use it to skip repeats.",
    "event_01jk8m2x3y4z",
  ),
);

const createdAtOutput = out.nullable(
  out.string("When Exa created the event, as an ISO date.", "2026-12-23T09:00:05.000Z"),
);

const runFields: Record<string, OutputShape> = {
  eventId: eventIdOutput,
  eventType: out.nullable(out.string("The Exa event type.", "monitor.run.completed")),
  monitorId: out.nullable(out.string("The ID of the Exa monitor.", "mon_01jk8m2x3y4z")),
  runId: out.nullable(out.string("The ID of this run.", "run_01jk8m2x3y4z")),
  status: out.nullable(
    out.string(
      "How the run ended: completed, or failed or cancelled when When a check fails starts the workflow.",
      "completed",
    ),
  ),
  failReason: out.nullable(
    out.string(
      "Why the run failed, such as insufficient_credits or api_key_invalid. Null when it succeeded.",
    ),
  ),
};

export const searchRunOutput = out.object(
  {
    ...runFields,
    count: out.number("How many results came back.", 2),
    results: out.list(
      out.object(
        resultFields(out.nullable(out.string("A summary of the page, when Summary was chosen."))),
        "One result.",
      ),
      "The results of this run, best match first. Empty when the run failed.",
    ),
    output: out.nullable(
      out.unknown(
        "What Exa wrote from the results: a short text, or data shaped like the schema. Null when the run failed.",
      ),
    ),
    grounding: groundingOutput,
    startedAt: out.nullable(out.string("When the run started, as an ISO date.")),
    completedAt: out.nullable(out.string("When the run finished, as an ISO date.")),
    createdAt: createdAtOutput,
  },
  "One run of the search monitor.",
);

const fetchedFields: Record<string, OutputShape> = {
  fetchedAt: out.nullable(out.string("When Exa read the page this time, as an ISO date.")),
  previousFetchedAt: out.nullable(
    out.string("When Exa read the page the time before, as an ISO date."),
  ),
};

export const pageChangeOutput = out.object(
  {
    ...runFields,
    changed: out.boolean("True when at least one page changed."),
    changedCount: out.number("How many pages changed.", 1),
    changes: out.list(
      out.object(
        {
          url: out.string("The address of the page.", "https://example.com/pricing"),
          content: out.nullable(
            out.unknown(
              "What changed, as Exa describes it: text, or data shaped like the schema when one was given.",
            ),
          ),
          diff: out.nullable(out.string("The change as a diff of the page text.")),
          ...fetchedFields,
        },
        "One page that changed.",
      ),
      "The pages that changed. Empty when nothing changed.",
    ),
    pages: out.list(
      out.object(
        {
          url: out.string("The address of the page.", "https://example.com/pricing"),
          hasChange: out.boolean("True when the page changed."),
          statusCode: out.nullable(out.number("The status the site answered with.", 200)),
          ...fetchedFields,
          error: out.nullable(out.string("Why Exa could not read the page, as an Exa error tag.")),
        },
        "One page that was checked.",
      ),
      "Every page that was checked, up to the first 25.",
    ),
    hasMore: out.boolean(
      "True when more than 25 pages were checked and only the first 25 are listed.",
    ),
    completedAt: out.nullable(out.string("When the check finished, as an ISO date.")),
    createdAt: createdAtOutput,
  },
  "One check of the pages.",
);

export function websetEventOutput(event: WebsetEvent) {
  const item = event.startsWith("webset.item.");
  const search = event.startsWith("webset.search.");
  const nullOutput = out.nullable({ type: "null" });
  return out.object(
    {
      eventId: eventIdOutput,
      eventType: out.nullable(out.string("The Exa event type.", event)),
      websetId: out.nullable(out.string("The ID of the webset.", "webset_01jk8m2x3y4z")),
      createdAt: createdAtOutput,
      item: item ? websetItemOutput : nullOutput,
      webset: !item && !search ? websetSummaryOutput : nullOutput,
      search: search ? websetSearchOutput : nullOutput,
    },
    "The webset event.",
  );
}
