import type { JsonValue } from "../../graph.ts";
import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { isRecord, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { rows, strings } from "./shape.ts";

const variantKeys: Record<string, string> = {
  person: "person",
  company: "company",
  article: "article",
  research_paper: "researchPaper",
  custom: "custom",
};

function valueOf(result: string[] | null, format: string | null): JsonValue {
  const first = result?.[0] ?? null;
  if (first === null || format !== "number") return first;
  const cleaned = first.replace(/[,\s]/g, "");
  const number = cleaned ? Number(cleaned) : Number.NaN;
  return Number.isFinite(number) ? number : first;
}

function enrichmentNameOf(enrichment: JsonRecord | undefined, id: string) {
  return stringOf(enrichment?.title) ?? stringOf(enrichment?.description) ?? id;
}

export function websetEnrichmentOf(value: JsonValue | undefined) {
  const enrichment = isRecord(value) ? value : {};
  return {
    id: stringOf(enrichment.id) ?? "",
    status: stringOf(enrichment.status),
    title: stringOf(enrichment.title),
    description: stringOf(enrichment.description),
    format: stringOf(enrichment.format),
  };
}

export function websetItemOf(item: JsonValue | undefined, enrichments: JsonValue = []) {
  const record = isRecord(item) ? item : {};
  const properties = isRecord(record.properties) ? record.properties : {};
  const type = stringOf(properties.type);
  const variantKey = type ? variantKeys[type] : undefined;
  const variantValue = variantKey ? properties[variantKey] : undefined;
  const variant = isRecord(variantValue) ? variantValue : {};
  const known = new Map(
    rows(enrichments).map((enrichment) => [stringOf(enrichment.id), enrichment]),
  );
  const enrichmentList = rows(record.enrichments).map((result) => {
    const id = stringOf(result.enrichmentId) ?? "";
    const format = stringOf(result.format);
    const values = Array.isArray(result.result) ? strings(result.result) : null;
    return {
      id,
      title: enrichmentNameOf(known.get(id), id),
      format,
      status: stringOf(result.status),
      result: values,
      value: valueOf(values, format),
      reasoning: stringOf(result.reasoning),
      references: rows(result.references).map((reference) => ({
        title: stringOf(reference.title),
        snippet: stringOf(reference.snippet),
        url: stringOf(reference.url) ?? "",
      })),
    };
  });
  const named: JsonRecord = {};
  for (const enrichment of enrichmentList) {
    named[enrichment.title in named ? enrichment.id : enrichment.title] = enrichment.value;
  }
  const criteria = rows(record.evaluations).map((evaluation) => ({
    criterion: stringOf(evaluation.criterion) ?? "",
    satisfied: stringOf(evaluation.satisfied),
    reasoning: stringOf(evaluation.reasoning),
  }));
  return {
    id: stringOf(record.id) ?? "",
    type,
    url: stringOf(properties.url),
    name: stringOf(variant.name) ?? stringOf(variant.title),
    description: stringOf(properties.description),
    content: stringOf(properties.content),
    properties: variant,
    enrichments: named,
    enrichmentList,
    criteria,
    matched: criteria.every((criterion) => criterion.satisfied !== "no"),
    createdAt: stringOf(record.createdAt),
  };
}

export function websetSearchOf(value: JsonValue | undefined) {
  const search = isRecord(value) ? value : {};
  const entity = isRecord(search.entity) ? search.entity : {};
  const progress = isRecord(search.progress) ? search.progress : {};
  return {
    id: stringOf(search.id) ?? "",
    status: stringOf(search.status),
    query: stringOf(search.query),
    entityType: stringOf(entity.type),
    criteria: rows(search.criteria).map((criterion) => ({
      description: stringOf(criterion.description),
      successRate: numberOf(criterion.successRate),
    })),
    count: numberOf(search.count),
    found: numberOf(progress.found),
    analyzed: numberOf(progress.analyzed),
    completion: numberOf(progress.completion),
    canceledReason: stringOf(search.canceledReason),
    createdAt: stringOf(search.createdAt),
    updatedAt: stringOf(search.updatedAt),
  };
}

export function websetOf(value: JsonValue | undefined) {
  const webset = isRecord(value) ? value : {};
  return {
    id: stringOf(webset.id) ?? "",
    status: stringOf(webset.status),
    finished: webset.status === "idle",
    title: stringOf(webset.title),
    externalId: stringOf(webset.externalId),
    metadata: isRecord(webset.metadata) ? webset.metadata : {},
    dashboardUrl: stringOf(webset.dashboardUrl),
    searches: rows(webset.searches).map(websetSearchOf),
    enrichments: rows(webset.enrichments).map(websetEnrichmentOf),
    createdAt: stringOf(webset.createdAt),
    updatedAt: stringOf(webset.updatedAt),
  };
}

const referencesOutput = out.list(
  out.object(
    {
      title: out.nullable(out.string("The title of the source.")),
      snippet: out.nullable(out.string("The passage that backs it up.")),
      url: out.string("The address of the source.", "https://example.com/about"),
    },
    "One source.",
  ),
  "The pages the value comes from.",
);

export const websetItemOutput = out.object(
  {
    id: out.string("Exa's ID for the item.", "witem_01jx0q0b0d6xhhp7m5vfw6r1g2"),
    type: out.nullable(
      out.string("person, company, article, research_paper or custom.", "company"),
    ),
    url: out.nullable(out.string("The page the item was found on.", "https://acme.example")),
    name: out.nullable(
      out.string("The name of the person or company, or the title of the article.", "Acme"),
    ),
    description: out.nullable(out.string("What Exa found out about the item.")),
    content: out.nullable(out.string("The text of the page, for companies, articles and papers.")),
    properties: out.record(
      "Everything Exa knows about the item, such as the company's location and employees or the person's position and work history.",
    ),
    enrichments: out.record(
      "Each enrichment's value by its title, ready to use in a template. A number enrichment is a number, and the value is null until it is filled in.",
    ),
    enrichmentList: out.list(
      out.object(
        {
          id: out.string("The ID of the enrichment.", "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3"),
          title: out.string("The enrichment's title, or its description.", "CEO email"),
          format: out.nullable(
            out.string("text, date, number, options, email, phone or url.", "email"),
          ),
          status: out.nullable(out.string("pending, completed or canceled.", "completed")),
          result: out.nullable(
            out.list(out.string("One value."), "Every value Exa found, as text."),
          ),
          value: out.unknown("The first value. A number when the format is number."),
          reasoning: out.nullable(out.string("How Exa arrived at the value.")),
          references: referencesOutput,
        },
        "One enrichment.",
      ),
      "Every enrichment with its status, values and sources.",
    ),
    criteria: out.list(
      out.object(
        {
          criterion: out.string("The criterion.", "Is based in Europe"),
          satisfied: out.nullable(out.string("yes, no or unclear.", "yes")),
          reasoning: out.nullable(out.string("Why Exa decided so.")),
        },
        "One criterion.",
      ),
      "How the item did against each criterion.",
    ),
    matched: out.boolean("True when the item failed none of the criteria."),
    createdAt: out.nullable(out.string("When Exa found the item.", "2026-12-01T10:00:00.000Z")),
  },
  "One item.",
);

export const websetSearchOutput = out.object(
  {
    id: out.string("The ID of the search.", "wsearch_01jx0q0b0d6xhhp7m5vfw6r1g4"),
    status: out.nullable(
      out.string("created, pending, running, completed or canceled.", "completed"),
    ),
    query: out.nullable(out.string("What the search looks for.")),
    entityType: out.nullable(out.string("What kind of items it looks for.", "company")),
    criteria: out.list(
      out.object(
        {
          description: out.nullable(out.string("The criterion.")),
          successRate: out.nullable(
            out.number("The share of checked candidates that met it, from 0 to 100.", 40),
          ),
        },
        "One criterion.",
      ),
      "The criteria of the search.",
    ),
    count: out.nullable(out.number("How many items the search aims for.", 10)),
    found: out.nullable(out.number("How many items it has found.", 10)),
    analyzed: out.nullable(out.number("How many candidates it has checked.", 42)),
    completion: out.nullable(out.number("How far along it is, from 0 to 100.", 100)),
    canceledReason: out.nullable(out.string("Why the search was canceled, if it was.")),
    createdAt: out.nullable(out.string("When the search started.", "2026-12-01T10:00:00.000Z")),
    updatedAt: out.nullable(out.string("When it last changed.", "2026-12-01T10:05:00.000Z")),
  },
  "One search.",
);

function websetFields(): Record<string, OutputShape> {
  return {
    id: out.string("The ID of the webset.", "webset_01jx0q0b0d6xhhp7m5vfw6r1g1"),
    status: out.nullable(out.string("idle, pending, running or paused.", "idle")),
    finished: out.boolean("True when the webset is idle: every search and enrichment is done."),
    title: out.nullable(out.string("The title of the webset.", "AI startups in Europe")),
    externalId: out.nullable(out.string("Your own ID for the webset.")),
    metadata: out.record("The metadata of the webset."),
    dashboardUrl: out.nullable(
      out.string(
        "Where to see the webset in Exa.",
        "https://websets.exa.ai/webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
      ),
    ),
    searches: out.list(websetSearchOutput, "The searches that fill the webset."),
    enrichments: out.list(
      out.object(
        {
          id: out.string("The ID of the enrichment.", "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3"),
          status: out.nullable(out.string("pending, canceled or completed.", "completed")),
          title: out.nullable(out.string("The enrichment's title.", "CEO email")),
          description: out.nullable(out.string("What the enrichment fills in.")),
          format: out.nullable(out.string("The format of its values.", "email")),
        },
        "One enrichment.",
      ),
      "The columns Exa fills in for each item.",
    ),
    createdAt: out.nullable(out.string("When the webset was made.", "2026-12-01T10:00:00.000Z")),
    updatedAt: out.nullable(out.string("When it last changed.", "2026-12-01T10:05:00.000Z")),
  };
}

export const websetSummaryOutput = out.object(websetFields(), "The webset.");

export const websetOutput = out.object(
  {
    ...websetFields(),
    count: out.number("How many items came back.", 1),
    items: out.list(
      websetItemOutput,
      "The first 100 items. Empty when items were not asked for, or the webset has none yet.",
    ),
  },
  "The webset and its items.",
);

export const websetItemSample = {
  id: "witem_01jx0q0b0d6xhhp7m5vfw6r1g2",
  type: "company",
  url: "https://acme.example",
  name: "Acme",
  description: "Acme builds open source workflow tools for small teams.",
  content: null,
  properties: {
    name: "Acme",
    location: "Berlin, Germany",
    employees: 42,
    industry: "Software",
    about: "Open source workflow tools.",
    logoUrl: null,
  },
  enrichments: { "CEO email": "ada@acme.example", Employees: 42 },
  enrichmentList: [
    {
      id: "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3",
      title: "CEO email",
      format: "email",
      status: "completed",
      result: ["ada@acme.example"],
      value: "ada@acme.example",
      reasoning: "The about page lists Ada as CEO with this address.",
      references: [{ title: "About Acme", snippet: null, url: "https://acme.example/about" }],
    },
    {
      id: "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g5",
      title: "Employees",
      format: "number",
      status: "completed",
      result: ["42"],
      value: 42,
      reasoning: null,
      references: [],
    },
  ],
  criteria: [{ criterion: "Is based in Europe", satisfied: "yes", reasoning: "Based in Berlin." }],
  matched: true,
  createdAt: "2026-12-01T10:02:00.000Z",
} satisfies JsonValue;

export const websetSample = {
  id: "webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
  status: "idle",
  finished: true,
  title: "AI startups in Europe",
  externalId: null,
  metadata: {},
  dashboardUrl: "https://websets.exa.ai/webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
  searches: [
    {
      id: "wsearch_01jx0q0b0d6xhhp7m5vfw6r1g4",
      status: "completed",
      query: "AI startups in Europe",
      entityType: "company",
      criteria: [{ description: "Is based in Europe", successRate: 40 }],
      count: 10,
      found: 10,
      analyzed: 42,
      completion: 100,
      canceledReason: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:05:00.000Z",
    },
  ],
  enrichments: [
    {
      id: "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3",
      status: "completed",
      title: "CEO email",
      description: "Work email of the CEO",
      format: "email",
    },
    {
      id: "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g5",
      status: "completed",
      title: "Employees",
      description: "Number of employees",
      format: "number",
    },
  ],
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
} satisfies JsonValue;
