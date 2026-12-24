const bucket = "reports";
const key = "2026/summary.csv";
const url = "https://reports.s3.us-east-1.amazonaws.com/2026/summary.csv";
const etag = "9b2cf535f27731c974343645a3985328";
const lastModified = "2026-01-15T09:30:00.000Z";

const event = {
  type: "created",
  eventName: "ObjectCreated:Put",
  bucket,
  key,
  size: 2048,
  etag,
  eventTime: lastModified,
};

export const s3Samples = {
  upload: { bucket, key, etag, size: 2048, url },
  download: {
    bucket,
    key,
    file: { name: "summary.csv", mimeType: "text/csv", size: 2048 },
    contentType: "text/csv",
    size: 2048,
    etag,
    lastModified,
    metadata: { source: "chainos" },
  },
  info: {
    found: true,
    bucket,
    key,
    url,
    size: 2048,
    contentType: "text/csv",
    etag,
    lastModified,
    metadata: { source: "chainos" },
  },
  list: {
    files: [{ key, size: 2048, etag, lastModified, url }],
    folders: [],
    count: 1,
    nextToken: null,
    hasMore: false,
  },
  copy: {
    bucket: "archive",
    key,
    sourceBucket: bucket,
    sourceKey: key,
    etag,
    url: "https://archive.s3.us-east-1.amazonaws.com/2026/summary.csv",
  },
  deleted: { deleted: true, bucket, key },
  deletedMany: { bucket, deleted: [key], failed: [], deletedCount: 1, failedCount: 0 },
  signedUrl: {
    url: `${url}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=3600&X-Amz-Signature=2f4a`,
    method: "GET",
    bucket,
    key,
    expiresIn: 3600,
    expiresAt: "2026-01-15T10:30:00.000Z",
  },
  buckets: { buckets: [{ name: bucket, createdAt: lastModified }], count: 1 },
  fileChanged: { bucket, key, size: 2048, etag, lastModified, url },
  bucketEvent: { ...event, events: [event] },
};
