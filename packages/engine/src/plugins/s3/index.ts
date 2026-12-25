import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import { mimeTypeOfName } from "../dropbox/files.ts";
import { isFileValue, mimeHeaderOf } from "../files.ts";
import { assertSucceeded, callS3, connectionOf, failureOf, requestOf, urlOf } from "./api.ts";
import {
  bucketOf,
  headerValueOf,
  integerOf,
  isBlank,
  keyListOf,
  keyOf,
  metadataHeadersOf,
  optionalTextOf,
} from "./input.ts";
import {
  copyObject,
  deleteObjects,
  detailsOf,
  listBuckets,
  listObjects,
  maxKeysPerPage,
  objectUrlOf,
} from "./objects.ts";
import {
  bucketEventOutput,
  bucketsOutput,
  copyOutput,
  deletedManyOutput,
  deletedOutput,
  downloadOutput,
  fileChangedOutput,
  infoOutput,
  listOutput,
  signedUrlOutput,
  uploadOutput,
} from "./outputs.ts";
import { maxPagesPerCheck, pollObjects } from "./poll.ts";
import { s3Samples } from "./samples.ts";
import { s3Setup, s3WebhookSetup } from "./setup.ts";
import { presignUrl, uriEncode } from "./sigv4.ts";
import { putObject, uploadFile } from "./upload.ts";
import { eventsOf, isSignedWith, webhookSecretOf } from "./webhook.ts";

const yesNo = ["yes", "no"] as const;
const signMethods = ["GET", "PUT"] as const;
const eventKinds = ["any", "created", "deleted"] as const;
const intervals = ["1", "5", "15", "30", "60"] as const;

const defaultLimit = 100;
const defaultExpirySeconds = 3600;
const maxExpirySeconds = 7 * 24 * 60 * 60;
const maxDeleteKeys = 10_000;
const transferTimeoutMs = 120_000;

const yesNoOptions = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const bucketField: FieldSpec = {
  kind: "text",
  name: "bucket",
  label: "Bucket",
  placeholder: "reports",
  help: "Optional when the plugin has a default bucket.",
};

const keyField: FieldSpec = {
  kind: "text",
  name: "key",
  label: "File key",
  placeholder: "2026/summary.csv",
  help: "The full path of the file inside the bucket.",
};

const metadataField: FieldSpec = {
  kind: "pairs",
  name: "metadata",
  label: "Metadata",
  keyPlaceholder: "Name",
  valuePlaceholder: "Value",
};

const cacheControlField: FieldSpec = {
  kind: "text",
  name: "cacheControl",
  label: "Cache-Control",
  placeholder: "max-age=3600",
  help: "Optional.",
};

const copyFields: FieldSpec[] = [
  {
    kind: "text",
    name: "sourceBucket",
    label: "Source bucket",
    help: "Optional when the plugin has a default bucket.",
  },
  { kind: "text", name: "sourceKey", label: "Source key", placeholder: "inbox/summary.csv" },
  {
    kind: "text",
    name: "destinationBucket",
    label: "Destination bucket",
    help: "Optional. The source bucket when empty.",
  },
  {
    kind: "text",
    name: "destinationKey",
    label: "Destination key",
    placeholder: "archive/summary.csv",
  },
];

const copyConfig = {
  sourceBucket: z.json().default(""),
  sourceKey: z.json().default(""),
  destinationBucket: z.json().default(""),
  destinationKey: z.json().default(""),
};

const requireKey = (config: Record<string, JsonValue>) =>
  isBlank(config.key) ? "Enter a file key." : null;

const requireCopy = (config: Record<string, JsonValue>) => {
  if (isBlank(config.sourceKey)) return "Enter the source key.";
  return isBlank(config.destinationKey) ? "Enter the destination key." : null;
};

function copyTargetsOf(
  config: Record<keyof typeof copyConfig, JsonValue>,
  source: Record<string, JsonValue>,
  connection: ReturnType<typeof connectionOf>,
) {
  const from = {
    bucket: bucketOf(config.sourceBucket, connection),
    key: keyOf(config.sourceKey, source.sourceKey, "the source key"),
  };
  const to = {
    bucket: optionalTextOf(config.destinationBucket)
      ? bucketOf(config.destinationBucket, connection)
      : from.bucket,
    key: keyOf(config.destinationKey, source.destinationKey, "the destination key"),
  };
  return { from, to, copySource: `/${from.bucket}/${uriEncode(from.key, true)}` };
}

function contentTypeOf(value: JsonValue, fallback: string) {
  return mimeHeaderOf(optionalTextOf(value) ?? fallback);
}

function uploadHeadersOf(config: {
  cacheControl: JsonValue;
  metadata: { key: string; value: string }[];
}) {
  const cacheControl = optionalTextOf(config.cacheControl);
  return {
    ...metadataHeadersOf(config.metadata),
    ...(cacheControl ? { "Cache-Control": headerValueOf(cacheControl, "Cache-Control") } : {}),
  };
}

export const s3Plugin = definePlugin({
  id: "s3",
  name: "S3 Bucket",
  description: "Files in Amazon S3, Cloudflare R2, MinIO and other S3-compatible storage.",
  icon: "Database",
  hosts: ["*"],
  installs: {
    access_key: {
      label: "S3 connection",
      description: "Connect to any S3-compatible storage with an access key.",
      setupGuide: "/general/plugins/s3/#set-up",
      setup: s3Setup,
      fields: [
        {
          kind: "text",
          name: "endpoint",
          label: "Endpoint URL",
          placeholder: "https://<account-id>.r2.cloudflarestorage.com",
          help: "Leave empty for Amazon S3.",
          optional: true,
          redact: false,
        },
        {
          kind: "text",
          name: "region",
          label: "Region",
          placeholder: "us-east-1",
          help: "us-east-1 when empty. Cloudflare R2 uses auto.",
          optional: true,
          redact: false,
        },
        { kind: "text", name: "accessKeyId", label: "Access key ID", redact: false },
        { kind: "secret", name: "secretAccessKey", label: "Secret access key" },
        {
          kind: "text",
          name: "bucket",
          label: "Default bucket",
          help: "Used when a node leaves its bucket empty.",
          optional: true,
          redact: false,
        },
        {
          kind: "select",
          name: "urlStyle",
          label: "URL style",
          help: "Automatic uses virtual-hosted addresses for AWS and path-style elsewhere.",
          options: [
            { value: "auto", label: "Automatic" },
            { value: "path", label: "Path-style" },
            { value: "virtual", label: "Virtual-hosted" },
          ],
          optional: true,
          redact: false,
        },
      ],
      test: async ({ values, http }) => {
        const connection = connectionOf(values);
        const { host } = connection.endpoint;
        if (connection.defaultBucket) {
          const bucket = bucketOf("", connection);
          await listObjects(http, connection, { bucket, limit: 1 });
          return `Connected to the bucket ${bucket} on ${host}.`;
        }
        const buckets = await listBuckets(http, connection);
        return `Connected to ${host}. The key can see ${buckets.length} ${buckets.length === 1 ? "bucket" : "buckets"}.`;
      },
    },
    webhook: {
      label: "S3 bucket webhook",
      description: "Receive bucket events, protected by a secret header.",
      setupGuide: "/general/plugins/s3/#send-bucket-events",
      setup: s3WebhookSetup,
      fields: [{ kind: "secret", name: "webhookSecret", label: "Webhook secret" }],
      test: async ({ values }) => {
        webhookSecretOf(values);
        return "The secret is long enough. It is checked for real when the first event arrives.";
      },
    },
  },
  triggers: {
    file_changed: {
      kind: "poll",
      label: "File Added or Updated",
      description: "Check a bucket on a timer and start a run for each new or changed file.",
      keyPrefix: "s3_file",
      install: "access_key",
      docs: {
        result:
          "{ bucket, key, size, etag, lastModified, url }. The content is not downloaded. The bucket is checked on a timer while the workflow is published and on.",
      },
      output: fileChangedOutput,
      sample: s3Samples.fileChanged,
      config: z.object({
        bucket: z.json().default(""),
        prefix: z.json().default(""),
        suffix: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        bucketField,
        {
          kind: "text",
          name: "prefix",
          label: "Prefix",
          placeholder: "uploads/",
          help: `Optional. A narrow prefix keeps checks fast. A check reads at most ${maxPagesPerCheck * maxKeysPerPage} files and fails beyond that.`,
        },
        {
          kind: "text",
          name: "suffix",
          label: "Only keys ending in",
          placeholder: ".csv",
          help: "Optional. Upper and lower case must match.",
        },
        {
          kind: "select",
          name: "interval",
          label: "Check every",
          help: "Your plan may set a longer minimum.",
          options: [
            { value: "1", label: "Minute" },
            { value: "5", label: "5 minutes" },
            { value: "15", label: "15 minutes" },
            { value: "30", label: "30 minutes" },
            { value: "60", label: "Hour" },
          ],
        },
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, http, state, limit }) => {
        const connection = connectionOf(installed);
        return pollObjects({
          http,
          connection,
          bucket: bucketOf(config.bucket, connection),
          prefix: (optionalTextOf(config.prefix) ?? "").replace(/^\/+/, ""),
          suffix: optionalTextOf(config.suffix) ?? "",
          state,
          limit,
        });
      },
    },
    bucket_event: {
      kind: "webhook",
      label: "Bucket Event",
      description: "Start the workflow as soon as the storage service reports a change.",
      keyPrefix: "s3_event",
      install: "webhook",
      docs: {
        result:
          "{ type, eventName, bucket, key, size, etag, eventTime, events }. type is created, deleted or other. events lists every matching event of the delivery. Runs only while the workflow is published and on.",
      },
      output: bucketEventOutput,
      sample: s3Samples.bucketEvent,
      config: z.object({
        event: z.enum(eventKinds).default("any"),
        prefix: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "event",
          label: "Run on",
          options: [
            { value: "any", label: "Any event" },
            { value: "created", label: "Files created" },
            { value: "deleted", label: "Files deleted" },
          ],
        },
        {
          kind: "text",
          name: "prefix",
          label: "Only keys starting with",
          placeholder: "uploads/",
          help: "Optional.",
        },
      ],
      method: () => "POST",
      parse: ({ request, config, installed }): WebhookParseResult => {
        if (!isSignedWith(request.headers, installed)) {
          return {
            response: {
              status: 401,
              headers: {},
              body: { error: "The x-chainos-secret header does not match the webhook secret." },
            },
          };
        }
        const prefix = textOf(config.prefix).trim();
        const events = eventsOf(request.body).filter(
          (event) =>
            (config.event === "any" || event.type === config.event) && event.key.startsWith(prefix),
        );
        const [first] = events;
        if (!first) return { response: { status: 200, headers: {}, body: { skipped: true } } };
        return { payload: { ...first, events } };
      },
    },
  },
  actions: {
    upload_file: {
      label: "Upload File",
      description: "Store a file from an earlier node in a bucket.",
      keyPrefix: "s3_upload",
      install: "access_key",
      docs: { result: "{ bucket, key, etag, size, url }." },
      output: uploadOutput,
      sample: s3Samples.upload,
      config: z.object({
        bucket: z.json().default(""),
        key: z.json().default(""),
        file: z.json().default(""),
        contentType: z.json().default(""),
        metadata: z.array(pairSchema).default([]),
        cacheControl: z.json().default(""),
        publicRead: z.enum(yesNo).default("no"),
      }),
      fields: [
        bucketField,
        keyField,
        {
          kind: "text",
          name: "file",
          label: "File",
          placeholder: "{{ download.file }}",
          help: "A file from an earlier node.",
        },
        {
          kind: "text",
          name: "contentType",
          label: "Content type",
          placeholder: "image/png",
          help: "Optional. The file's own type when empty.",
        },
        metadataField,
        cacheControlField,
        {
          kind: "select",
          name: "publicRead",
          label: "Anyone can read it",
          help: "Needs a bucket that allows ACLs. New AWS buckets and Cloudflare R2 do not.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => requireKey(config) ?? (isBlank(config.file) ? "Choose a file." : null),
      run: async ({ config, installed, http, files, limits, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        const { file } = config;
        if (!isFileValue(file)) {
          throw new Error("File must be a file from an earlier node, such as {{ download.file }}.");
        }
        const etag = await uploadFile({
          http,
          connection,
          files,
          limits,
          bucket,
          key,
          file,
          headers: {
            "Content-Type": contentTypeOf(
              config.contentType,
              file.mimeType || "application/octet-stream",
            ),
            ...uploadHeadersOf(config),
            ...(config.publicRead === "yes" ? { "x-amz-acl": "public-read" } : {}),
          },
        });
        return {
          output: {
            bucket,
            key,
            etag,
            size: file.size,
            url: objectUrlOf(connection, bucket, key),
          },
        };
      },
    },
    upload_text: {
      label: "Upload Text",
      description: "Save text or JSON, such as a report or a log, as a file.",
      keyPrefix: "s3_upload_text",
      install: "access_key",
      docs: { result: "{ bucket, key, etag, size, url }." },
      output: uploadOutput,
      sample: s3Samples.upload,
      config: z.object({
        bucket: z.json().default(""),
        key: z.json().default(""),
        content: z.json().default(""),
        contentType: z.json().default(""),
        metadata: z.array(pairSchema).default([]),
        cacheControl: z.json().default(""),
      }),
      fields: [
        bucketField,
        keyField,
        {
          kind: "textarea",
          name: "content",
          label: "Content",
          rows: 8,
          placeholder: "{{ nodes.report.output }}",
          help: "Text, or a value from an earlier node, which is saved as JSON.",
        },
        {
          kind: "text",
          name: "contentType",
          label: "Content type",
          placeholder: "text/csv",
          help: "Optional. Worked out from the key's ending when empty.",
        },
        metadataField,
        cacheControlField,
      ],
      validate: requireKey,
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        const isStructured = config.content !== null && typeof config.content === "object";
        const bytes = new TextEncoder().encode(
          isStructured ? JSON.stringify(config.content, null, 2) : textOf(config.content),
        );
        const guessed = isStructured ? "application/json" : mimeTypeOfName(key);
        const fallback = guessed === "application/octet-stream" ? "text/plain" : guessed;
        const etag = await putObject({
          http,
          connection,
          bucket,
          key,
          bytes,
          headers: {
            "Content-Type": contentTypeOf(config.contentType, `${fallback}; charset=utf-8`),
            ...uploadHeadersOf(config),
          },
        });
        return {
          output: {
            bucket,
            key,
            etag,
            size: bytes.byteLength,
            url: objectUrlOf(connection, bucket, key),
          },
        };
      },
    },
    download_file: {
      label: "Download File",
      description: "Get a file from a bucket.",
      keyPrefix: "s3_download",
      install: "access_key",
      docs: {
        result: "{ bucket, key, file, contentType, size, etag, lastModified, metadata }.",
      },
      output: downloadOutput,
      sample: s3Samples.download,
      config: z.object({ bucket: z.json().default(""), key: z.json().default("") }),
      fields: [bucketField, keyField],
      validate: requireKey,
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        const response = await http.downloadFile(
          await requestOf(connection, { bucket, key, timeoutMs: transferTimeoutMs }),
          { name: key.split("/").filter(Boolean).at(-1) ?? "file" },
        );
        if (response.status >= 300 || !response.file) {
          throw new Error(failureOf(response.status, response.body));
        }
        const { file } = response;
        return { output: { bucket, key, file, size: file.size, ...detailsOf(response) } };
      },
    },
    get_file_info: {
      label: "Get File Info",
      description: "Check whether a file exists and read its details.",
      keyPrefix: "s3_info",
      install: "access_key",
      docs: {
        result: "{ found, bucket, key, url, size, contentType, etag, lastModified, metadata }.",
        outputs: "found, not_found",
      },
      output: infoOutput,
      sample: s3Samples.info,
      config: z.object({ bucket: z.json().default(""), key: z.json().default("") }),
      fields: [bucketField, keyField],
      validate: requireKey,
      outputs: () => [
        { id: "found", label: "Found" },
        { id: "not_found", label: "Not found" },
      ],
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        const response = await http.request(
          await requestOf(connection, { method: "HEAD", bucket, key }),
        );
        const base = { bucket, key, url: objectUrlOf(connection, bucket, key) };
        if (response.status === 404) {
          // A HEAD answer has no body, so a missing bucket is only told apart by listing it.
          await listObjects(http, connection, { bucket, limit: 1 }).catch((error: Error) => {
            if (error.message.includes("NoSuchBucket")) throw error;
          });
          return {
            output: {
              found: false,
              ...base,
              size: null,
              contentType: null,
              etag: null,
              lastModified: null,
              metadata: {},
            },
            handles: ["not_found"],
          };
        }
        assertSucceeded(response);
        return {
          output: {
            found: true,
            ...base,
            size: Number(response.headers["content-length"] ?? 0),
            ...detailsOf(response),
          },
          handles: ["found"],
        };
      },
    },
    list_files: {
      label: "List Files",
      description: "List the files in a bucket, one page at a time.",
      keyPrefix: "s3_files",
      install: "access_key",
      docs: { result: "{ files, folders, count, nextToken, hasMore }." },
      output: listOutput,
      sample: s3Samples.list,
      config: z.object({
        bucket: z.json().default(""),
        prefix: z.json().default(""),
        folders: z.enum(yesNo).default("no"),
        limit: z.json().default(String(defaultLimit)),
        token: z.json().default(""),
      }),
      fields: [
        bucketField,
        { kind: "text", name: "prefix", label: "Prefix", placeholder: "2026/", help: "Optional." },
        {
          kind: "select",
          name: "folders",
          label: "Folder mode",
          help: "Lists one level, with subfolders returned separately.",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${maxKeysPerPage}. Default ${defaultLimit}.`,
        },
        {
          kind: "text",
          name: "token",
          label: "Continuation token",
          help: "Optional. The nextToken of an earlier page.",
        },
      ],
      run: async ({ config, installed, http }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const inFolders = config.folders === "yes";
        let prefix = (optionalTextOf(config.prefix) ?? "").replace(/^\/+/, "");
        if (inFolders && prefix && !prefix.endsWith("/")) prefix = `${prefix}/`;
        const page = await listObjects(http, connection, {
          bucket,
          prefix,
          delimiter: inFolders ? "/" : undefined,
          limit: integerOf(config.limit, {
            label: "Most results",
            min: 1,
            max: maxKeysPerPage,
            fallback: defaultLimit,
          }),
          token: optionalTextOf(config.token),
        });
        const files = page.objects.map((object) => ({
          ...object,
          url: objectUrlOf(connection, bucket, object.key),
        }));
        return {
          output: {
            files,
            folders: page.folders,
            count: files.length,
            nextToken: page.nextToken,
            hasMore: page.nextToken !== null,
          },
        };
      },
    },
    copy_file: {
      label: "Copy File",
      description: "Copy a file to another key or bucket.",
      keyPrefix: "s3_copy",
      install: "access_key",
      docs: { result: "{ bucket, key, sourceBucket, sourceKey, etag, url }." },
      output: copyOutput,
      sample: s3Samples.copy,
      config: z.object(copyConfig),
      fields: copyFields,
      validate: requireCopy,
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const { from, to, copySource } = copyTargetsOf(config, node.config, connection);
        return { output: await copyObject(http, connection, from, to, copySource) };
      },
    },
    move_file: {
      label: "Move File",
      description: "Move or rename a file by copying it and deleting the original.",
      keyPrefix: "s3_move",
      install: "access_key",
      docs: { result: "{ bucket, key, sourceBucket, sourceKey, etag, url }." },
      output: copyOutput,
      sample: s3Samples.copy,
      config: z.object(copyConfig),
      fields: copyFields,
      validate: requireCopy,
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const { from, to, copySource } = copyTargetsOf(config, node.config, connection);
        if (from.bucket === to.bucket && from.key === to.key) {
          throw new Error("The source and destination are the same file.");
        }
        const copied = await copyObject(http, connection, from, to, copySource);
        await callS3(http, connection, { method: "DELETE", ...from });
        return { output: copied };
      },
    },
    delete_file: {
      label: "Delete File",
      description: "Delete one file from a bucket.",
      keyPrefix: "s3_delete",
      install: "access_key",
      docs: { result: "{ deleted, bucket, key }." },
      output: deletedOutput,
      sample: s3Samples.deleted,
      config: z.object({ bucket: z.json().default(""), key: z.json().default("") }),
      fields: [bucketField, keyField],
      validate: requireKey,
      run: async ({ config, installed, http, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        await callS3(http, connection, { method: "DELETE", bucket, key });
        return { output: { deleted: true, bucket, key } };
      },
    },
    delete_files: {
      label: "Delete Files",
      description: "Delete many files from a bucket at once.",
      keyPrefix: "s3_delete_files",
      install: "access_key",
      docs: { result: "{ bucket, deleted, failed, deletedCount, failedCount }." },
      output: deletedManyOutput,
      sample: s3Samples.deletedMany,
      config: z.object({ bucket: z.json().default(""), keys: z.json().default("") }),
      fields: [
        bucketField,
        {
          kind: "textarea",
          name: "keys",
          label: "File keys",
          rows: 6,
          placeholder: "tmp/a.txt\ntmp/b.txt",
          help: "One key per line, or a list from an earlier node.",
        },
      ],
      validate: (config) => (isBlank(config.keys) ? "Enter the file keys." : null),
      run: async ({ config, installed, http, node, evaluate }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const keys = await keyListOf(config.keys, node.config.keys, evaluate);
        if (keys.length > maxDeleteKeys) {
          throw new Error(`Delete at most ${maxDeleteKeys} files at a time.`);
        }
        const { deleted, failed } = await deleteObjects(http, connection, bucket, keys);
        return {
          output: {
            bucket,
            deleted,
            failed,
            deletedCount: deleted.length,
            failedCount: failed.length,
          },
        };
      },
    },
    create_signed_url: {
      label: "Create Signed URL",
      description: "Make a temporary link to download or upload a private file.",
      keyPrefix: "s3_signed_url",
      install: "access_key",
      docs: { result: "{ url, method, bucket, key, expiresIn, expiresAt }." },
      output: signedUrlOutput,
      sample: s3Samples.signedUrl,
      config: z.object({
        bucket: z.json().default(""),
        key: z.json().default(""),
        method: z.enum(signMethods).default("GET"),
        expiresIn: z.json().default(String(defaultExpirySeconds)),
      }),
      fields: [
        bucketField,
        keyField,
        {
          kind: "select",
          name: "method",
          label: "The link is for",
          options: [
            { value: "GET", label: "Downloading (GET)" },
            { value: "PUT", label: "Uploading (PUT)" },
          ],
        },
        {
          kind: "text",
          name: "expiresIn",
          label: "Expires in seconds",
          help: `Default ${defaultExpirySeconds}. At most ${maxExpirySeconds}, which is 7 days.`,
        },
      ],
      validate: requireKey,
      run: async ({ config, installed, node }) => {
        const connection = connectionOf(installed);
        const bucket = bucketOf(config.bucket, connection);
        const key = keyOf(config.key, node.config.key);
        const expiresIn = integerOf(config.expiresIn, {
          label: "Expires in seconds",
          min: 1,
          max: maxExpirySeconds,
          fallback: defaultExpirySeconds,
        });
        const now = new Date();
        const url = await presignUrl({
          credentials: connection,
          method: config.method,
          url: urlOf(connection, bucket, key),
          expiresIn,
          now,
        });
        return {
          output: {
            url,
            method: config.method,
            bucket,
            key,
            expiresIn,
            expiresAt: new Date(now.getTime() + expiresIn * 1000).toISOString(),
          },
        };
      },
    },
    list_buckets: {
      label: "List Buckets",
      description: "List the buckets the access key can see.",
      keyPrefix: "s3_buckets",
      install: "access_key",
      docs: { result: "{ buckets, count }." },
      output: bucketsOutput,
      sample: s3Samples.buckets,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http }) => {
        const buckets = await listBuckets(http, connectionOf(installed));
        return { output: { buckets, count: buckets.length } };
      },
    },
  },
});
