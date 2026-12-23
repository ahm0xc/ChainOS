import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { websetItemOutput } from "./websets.ts";

const costOutput = out.nullable(
  out.number("What Exa estimates the request cost, in US dollars.", 0.007),
);

const requestIdOutput = out.nullable(
  out.string(
    "The ID Exa gave the request. Exa support asks for it.",
    "b5947044c4b78efa9552a7c89b306d95",
  ),
);

export function resultFields(summary: OutputShape): Record<string, OutputShape> {
  return {
    title: out.nullable(out.string("The title of the page.", "Example Domain")),
    url: out.string("The address of the page.", "https://example.com/"),
    id: out.nullable(
      out.string("Exa's ID for the page. Often the same as the URL.", "https://example.com/"),
    ),
    publishedDate: out.nullable(
      out.string("When the page was published, as an ISO date.", "2026-11-02T00:00:00.000Z"),
    ),
    author: out.nullable(out.string("Who wrote the page, when Exa knows.")),
    image: out.nullable(out.string("The address of the page's main image.")),
    favicon: out.nullable(out.string("The address of the site's icon.")),
    text: out.nullable(out.string("The text of the page, when it was asked for.")),
    highlights: out.list(
      out.string("One passage."),
      "The passages that best match the query, when they were asked for.",
    ),
    summary,
  };
}

export const groundingOutput = out.list(
  out.object(
    {
      field: out.string("The part of what Exa wrote that this backs up.", "content"),
      citations: out.list(
        out.object(
          {
            url: out.string("The address of the source.", "https://example.com/"),
            title: out.nullable(out.string("The title of the source.")),
          },
          "One source.",
        ),
        "The pages this part is based on.",
      ),
      confidence: out.nullable(out.string("low, medium or high.", "high")),
    },
    "The sources for one part of what Exa wrote.",
  ),
  "Where each part of what Exa wrote comes from. Empty when Exa wrote nothing.",
);

export const searchOutput = out.object(
  {
    count: out.number("How many results came back.", 2),
    results: out.list(
      out.object(
        resultFields(out.nullable(out.string("A summary of the page, when Summary was chosen."))),
        "One result.",
      ),
      "The results, best match first.",
    ),
    output: out.nullable(
      out.unknown(
        "What Exa wrote from the results: text, or data shaped like the schema. Null when Write from the results is No.",
      ),
    ),
    grounding: groundingOutput,
    searchTimeMs: out.nullable(out.number("How long Exa took, in milliseconds.", 812)),
    costDollars: costOutput,
    requestId: requestIdOutput,
  },
  "The search results.",
);

export const contentsOutput = out.object(
  {
    count: out.number("How many pages were read.", 1),
    results: out.list(
      out.object(
        resultFields(
          out.nullable(
            out.unknown(
              "A summary of the page, when asked for. It is data shaped like the summary schema when one was given.",
            ),
          ),
        ),
        "One page.",
      ),
      "The pages that were read.",
    ),
    failed: out.list(
      out.object(
        {
          url: out.string("The URL that could not be read.", "https://example.com/missing"),
          error: out.nullable(out.string("Why, as an Exa error tag.", "CRAWL_NOT_FOUND")),
          httpStatus: out.nullable(out.number("The status the site answered with.", 404)),
        },
        "One URL that failed.",
      ),
      "The URLs Exa could not read. Empty when every page was read.",
    ),
    costDollars: costOutput,
    requestId: requestIdOutput,
  },
  "The pages that were read.",
);

export const answerOutput = out.object(
  {
    answer: out.unknown("The answer: text, or data shaped like the schema when one was given."),
    citations: out.list(
      out.object(
        {
          title: out.nullable(out.string("The title of the source.", "Example Domain")),
          url: out.string("The address of the source.", "https://example.com/"),
          publishedDate: out.nullable(
            out.string("When it was published, as an ISO date.", "2026-11-02T00:00:00.000Z"),
          ),
          author: out.nullable(out.string("Who wrote it, when Exa knows.")),
          text: out.nullable(out.string("The text of the source, when Include source text is on.")),
        },
        "One source.",
      ),
      "The pages the answer is based on.",
    ),
    costDollars: costOutput,
    requestId: requestIdOutput,
  },
  "The answer and its sources.",
);

export const agentRunOutput = out.object(
  {
    id: out.string("The ID of the run.", "agent_run_01jx0q0b0d6xhhp7m5vfw6r1g0"),
    status: out.string("queued, running, completed, failed or cancelled.", "completed"),
    finished: out.boolean("True when the run is over: completed, failed or cancelled."),
    stopReason: out.nullable(
      out.string(
        "Why the run stopped, such as schema_satisfied, budget_reached or cancelled.",
        "schema_satisfied",
      ),
    ),
    text: out.nullable(out.string("What the agent wrote. Null until the run is over.")),
    data: out.nullable(
      out.unknown("The data shaped like the schema, when one was given. Null otherwise."),
    ),
    grounding: groundingOutput,
    error: out.nullable(out.string("Why the run failed. Null unless it failed.")),
    costDollars: out.nullable(
      out.number("What Exa estimates the run cost so far, in US dollars.", 0.1),
    ),
    usage: out.object(
      {
        agentComputeUnits: out.nullable(out.number("The compute units the agent used.", 1)),
        searches: out.nullable(out.number("How many searches it ran.", 12)),
        emails: out.nullable(out.number("How many email addresses it looked up.", 0)),
        phoneNumbers: out.nullable(out.number("How many phone numbers it looked up.", 0)),
      },
      "What the run used.",
    ),
    createdAt: out.nullable(out.string("When the run started.", "2026-12-01T10:00:00.000Z")),
    completedAt: out.nullable(
      out.string("When the run ended. Null while it runs.", "2026-12-01T10:01:30.000Z"),
    ),
  },
  "The agent run.",
);

export const websetItemsOutput = out.object(
  {
    count: out.number("How many items came back.", 1),
    items: out.list(websetItemOutput, "The items, oldest first."),
    hasMore: out.boolean("True when the webset holds more items than came back."),
    nextCursor: out.nullable(
      out.string("Pass it as Continue from to read the next items. Null when there are no more."),
    ),
  },
  "The items of the webset.",
);

export const websetEnrichmentOutput = out.object(
  {
    id: out.string("The ID of the enrichment.", "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3"),
    status: out.nullable(out.string("pending, canceled or completed.", "pending")),
    websetId: out.nullable(out.string("The webset it belongs to.")),
    title: out.nullable(out.string("The title Exa gave it.", "CEO email")),
    description: out.nullable(out.string("What it fills in.")),
    format: out.nullable(out.string("text, date, number, options, email, phone or url.", "email")),
    options: out.list(out.string("One option."), "The options to pick from, for options."),
    createdAt: out.nullable(out.string("When it was added.", "2026-12-01T10:00:00.000Z")),
  },
  "The enrichment.",
);

export const deletedWebsetOutput = out.object(
  {
    id: out.string("The ID of the deleted webset.", "webset_01jx0q0b0d6xhhp7m5vfw6r1g1"),
    deleted: out.boolean("Always true."),
    title: out.nullable(out.string("Its title.")),
    externalId: out.nullable(out.string("Your own ID for it.")),
  },
  "The deleted webset.",
);
