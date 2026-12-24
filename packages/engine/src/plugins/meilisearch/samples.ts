const movie = { id: 143, title: "Batman", genres: ["Action"] };

const task = {
  uid: 42,
  taskUid: 42,
  indexUid: "movies",
  status: "succeeded",
  type: "documentAdditionOrUpdate",
  details: { receivedDocuments: 1, indexedDocuments: 1 },
  error: null,
  duration: "PT0.120S",
  enqueuedAt: "2026-01-15T09:30:00.000000Z",
  startedAt: "2026-01-15T09:30:00.100000Z",
  finishedAt: "2026-01-15T09:30:00.220000Z",
};

const page = {
  hits: [movie],
  count: 1,
  estimatedTotalHits: 1,
  totalHits: null,
  processingTimeMs: 1,
};

export const meilisearchSamples = {
  task,
  failedTask: {
    ...task,
    status: "failed",
    details: { receivedDocuments: 1, indexedDocuments: 0 },
    error: {
      message: "Document doesn't have a `id` attribute.",
      code: "missing_document_id",
      type: "invalid_request",
      link: "https://docs.meilisearch.com/errors#missing_document_id",
    },
  },
  search: { ...page, query: "batman", facetDistribution: null },
  multiSearch: { results: [{ indexUid: "movies", hits: [movie], query: "batman" }], count: 1 },
  similar: { ...page, id: "144" },
  document: { found: true, document: movie },
  documents: { documents: [movie], count: 1, total: 1, limit: 20, offset: 0 },
  indexes: {
    indexes: [
      {
        uid: "movies",
        primaryKey: "id",
        createdAt: "2026-01-15T09:30:00Z",
        updatedAt: "2026-01-15T09:30:00Z",
      },
    ],
    count: 1,
    total: 1,
  },
  stats: {
    indexUid: "movies",
    numberOfDocuments: 120,
    isIndexing: false,
    fieldDistribution: { id: 120, title: 120 },
  },
  settings: {
    indexUid: "movies",
    settings: { filterableAttributes: ["genres"], sortableAttributes: ["release_date"] },
  },
};
