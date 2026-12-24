import { out } from "../output.ts";

const bucket = out.string("The bucket.", "reports");
const key = out.string("The key of the file.", "2026/summary.csv");
const url = out.string(
  "The address of the file. It only opens without a key if the file is public.",
);
const etag = out.nullable(out.string("The entity tag the service gave the content."));
const size = out.number("The size in bytes.", 2048);
const lastModified = out.nullable(out.string("When it last changed, as an ISO date."));
const metadata = out.record("The user metadata, without the x-amz-meta- prefix.");

export const uploadOutput = out.object({ bucket, key, etag, size, url }, "The stored file.");

export const downloadOutput = out.object(
  {
    bucket,
    key,
    file: out.file("The downloaded file, ready to pass to other nodes."),
    contentType: out.nullable(out.string("The content type.", "text/csv")),
    size,
    etag,
    lastModified,
    metadata,
  },
  "The downloaded file.",
);

export const infoOutput = out.object(
  {
    found: out.boolean("Whether there is a file at the key."),
    bucket,
    key,
    url,
    size: out.nullable(size),
    contentType: out.nullable(out.string("The content type.", "text/csv")),
    etag,
    lastModified,
    metadata,
  },
  "The details of the file.",
);

export const listOutput = out.object(
  {
    files: out.list(
      out.object({ key, size, etag, lastModified, url }, "One file."),
      "The files, ordered by key.",
    ),
    folders: out.list(out.string("A folder prefix.", "2026/"), "The folders, in folder mode."),
    count: out.number("How many files are on this page.", 1),
    nextToken: out.nullable(out.string("Pass this back to get the next page.")),
    hasMore: out.boolean("Whether there is another page."),
  },
  "One page of files.",
);

export const copyOutput = out.object(
  {
    bucket: out.string("The destination bucket.", "archive"),
    key: out.string("The destination key.", "2026/summary.csv"),
    sourceBucket: out.string("The source bucket.", "reports"),
    sourceKey: out.string("The source key.", "inbox/summary.csv"),
    etag,
    url,
  },
  "The new copy.",
);

export const deletedOutput = out.object(
  { deleted: out.boolean("Always true, also when there was no file at the key."), bucket, key },
  "The result of the deletion.",
);

export const deletedManyOutput = out.object(
  {
    bucket,
    deleted: out.list(out.string("A key.", "tmp/a.txt"), "The keys that were deleted."),
    failed: out.list(
      out.object(
        {
          key: out.string("The key.", "locked/a.txt"),
          code: out.string("The error code.", "AccessDenied"),
          message: out.string("The error message.", "Access Denied"),
        },
        "One failure.",
      ),
      "The keys that could not be deleted.",
    ),
    deletedCount: out.number("How many were deleted.", 2),
    failedCount: out.number("How many failed.", 0),
  },
  "The result of the batch deletion.",
);

export const signedUrlOutput = out.object(
  {
    url: out.string("A link that works without a key until it expires."),
    method: out.string("GET to download, PUT to upload.", "GET"),
    bucket,
    key,
    expiresIn: out.number("How many seconds the link works for.", 3600),
    expiresAt: out.string("When the link stops working, as an ISO date."),
  },
  "The signed link.",
);

export const bucketsOutput = out.object(
  {
    buckets: out.list(
      out.object(
        {
          name: out.string("The bucket name.", "reports"),
          createdAt: out.nullable(out.string("When it was created, as an ISO date.")),
        },
        "One bucket.",
      ),
      "The buckets the key can see.",
    ),
    count: out.number("How many buckets came back.", 1),
  },
  "The buckets.",
);

export const fileChangedOutput = out.object(
  { bucket, key, size, etag, lastModified: out.string("When it changed, as an ISO date."), url },
  "The new or changed file.",
);

const eventFields = {
  type: out.string("created, deleted or other.", "created"),
  eventName: out.string("The name the service gave the event.", "ObjectCreated:Put"),
  bucket,
  key,
  size: out.nullable(size),
  etag,
  eventTime: out.nullable(out.string("When it happened, as an ISO date.")),
};

export const bucketEventOutput = out.object(
  {
    ...eventFields,
    events: out.list(
      out.object(eventFields, "One event."),
      "Every matching event in the delivery. The fields above are the first one.",
    ),
  },
  "The bucket event.",
);
