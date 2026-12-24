import { out } from "../output.ts";

const document = out.record("One document, with a field for each attribute.");

const taskFields = {
  uid: out.number("The task UID.", 42),
  taskUid: out.number("The same task UID, to pass to Get Task.", 42),
  indexUid: out.nullable(out.string("The index the task changed.", "movies")),
  status: out.string("enqueued, processing, succeeded, failed or canceled.", "succeeded"),
  type: out.string("The kind of task.", "documentAdditionOrUpdate"),
  details: out.nullable(out.record("Counts and settings, which differ by type of task.")),
  error: out.nullable(out.record("The message, code, type and link of a failed task.")),
  duration: out.nullable(out.string("How long the task took, as an ISO 8601 duration.")),
  enqueuedAt: out.nullable(out.string("When the task was queued.")),
  startedAt: out.nullable(out.string("When the task started.")),
  finishedAt: out.nullable(out.string("When the task finished.")),
};

export const taskOutput = out.object(taskFields, "The task.");

const pageFields = {
  hits: out.list(document, "The matching documents."),
  count: out.number("How many hits came back.", 1),
  estimatedTotalHits: out.nullable(out.number("About how many documents matched.", 1)),
  totalHits: out.nullable(out.number("Exactly how many documents matched, when paging by page.")),
  processingTimeMs: out.number("How long the search took, in milliseconds.", 1),
};

export const searchOutput = out.object(
  {
    ...pageFields,
    query: out.nullable(out.string("The words searched for.", "batman")),
    facetDistribution: out.nullable(out.record("Counts for each facet value, when asked for.")),
  },
  "The search results.",
);

export const similarOutput = out.object(
  { ...pageFields, id: out.string("The ID of the document compared with.", "143") },
  "The similar documents.",
);

export const multiSearchOutput = out.object(
  {
    results: out.list(
      out.record("The result of one query, with its indexUid and hits."),
      "One result for each query, in order.",
    ),
    count: out.number("How many results came back.", 1),
  },
  "The results of every query.",
);

export const documentOutput = out.object(
  {
    found: out.boolean("Whether the document exists."),
    document: out.nullable(out.record("The document, or null.")),
  },
  "The document.",
);

export const documentListOutput = out.object(
  {
    documents: out.list(document, "The documents."),
    count: out.number("How many documents came back.", 1),
    total: out.number("How many documents matched.", 1),
    limit: out.number("The most documents asked for.", 20),
    offset: out.number("How many documents were skipped.", 0),
  },
  "One page of documents.",
);

export const indexListOutput = out.object(
  {
    indexes: out.list(
      out.object(
        {
          uid: out.string("The index UID.", "movies"),
          primaryKey: out.nullable(out.string("The primary key.", "id")),
          createdAt: out.nullable(out.string("When the index was created.")),
          updatedAt: out.nullable(out.string("When the index last changed.")),
        },
        "One index.",
      ),
      "The indexes.",
    ),
    count: out.number("How many indexes came back.", 1),
    total: out.number("How many indexes there are.", 1),
  },
  "One page of indexes.",
);

export const indexStatsOutput = out.object(
  {
    indexUid: out.string("The index UID.", "movies"),
    numberOfDocuments: out.number("How many documents the index holds.", 120),
    isIndexing: out.boolean("Whether the index is being updated now."),
    fieldDistribution: out.record("How many documents have each attribute."),
  },
  "The index statistics.",
);

export const settingsOutput = out.object(
  {
    indexUid: out.string("The index UID.", "movies"),
    settings: out.record("Every setting of the index."),
  },
  "The index settings.",
);
