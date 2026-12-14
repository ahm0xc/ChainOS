import { homedir } from "node:os";
import { join } from "node:path";

import { env } from "../env";

export type BinaryDataMode = typeof env.BINARY_DATA_MODE;

export type S3Config = {
  endpoint: string | null;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

const megabyte = 1024 * 1024;

const defaultMaxMb: Record<BinaryDataMode, number> = { default: 5, filesystem: 250, s3: 500 };

export function binaryDataConfig() {
  const mode = env.BINARY_DATA_MODE;
  return {
    mode,
    maxFileBytes: (env.BINARY_DATA_MAX_MB ?? defaultMaxMb[mode]) * megabyte,
    directory: env.BINARY_DATA_DIR ?? join(homedir(), ".chainos", "files"),
  };
}

export function s3Config(): S3Config {
  const required = {
    S3_BUCKET: env.S3_BUCKET,
    S3_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `Files are set to be kept in S3, but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set.`,
    );
  }
  return {
    endpoint: env.S3_ENDPOINT?.replace(/\/+$/, "") ?? null,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET ?? "",
    accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
  };
}
