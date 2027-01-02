import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().optional().default("file:local.db"),
    DATABASE_AUTH_TOKEN: z.string().optional().default(""),
    AUTO_MIGRATE: z.enum(["true", "false"]).default("false"),
    MIGRATIONS_DIR: z.string().default("drizzle"),
    UPGRADE_BACKUPS: z.coerce.number().int().min(0).max(50).default(3),
    ALLOW_NEWER_DATABASE: z.enum(["true", "false"]).default("false"),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    SIGNUP_MODE: z.enum(["open", "first-user", "closed"]).default("open"),
    BETTER_AUTH_API_KEY: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    PLUGIN_GOOGLE_CLIENT_ID: z.string().optional(),
    PLUGIN_GOOGLE_CLIENT_SECRET: z.string().optional(),
    LOOPS_API_KEY: z.string().optional(),
    LOOPS_TRANSACTIONAL_ID: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    RESEND_FROM: z.string().optional(),
    MULTI_SESSION: z.enum(["true", "false"]).default("false"),
    MULTI_SESSION_MAX_ACCOUNTS: z.coerce.number().int().min(2).max(20).default(5),
    ENCRYPTION_KEY: z.string().min(32).optional(),
    MAX_CONCURRENT_RUNS: z.coerce.number().int().min(1).max(32).default(3),
    SANDBOX_MEMORY_MB: z.coerce.number().int().min(16).max(512).default(32),
    CODE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(120).default(10),
    RUN_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    MAX_LOOP_ITERATIONS: z.coerce.number().int().min(1).max(100000).default(1000),
    TRUSTED_PROXY_COUNT: z.coerce.number().int().min(0).max(10).optional(),
    WEBHOOK_BODY_LIMIT_KB: z.coerce.number().int().min(1).max(10240).default(1024),
    MAX_QUEUED_RUNS_PER_WORKFLOW: z.coerce.number().int().min(1).max(10000).default(100),
    MAX_WAIT_DAYS: z.coerce.number().int().min(1).max(3650).default(365),
    MAX_WAITING_RUNS_PER_WORKFLOW: z.coerce.number().int().min(1).max(100000).default(1000),
    ALLOW_PRIVATE_NETWORK: z.enum(["true", "false"]).default("false"),
    BINARY_DATA_MODE: z.enum(["default", "filesystem", "s3"]).default("default"),
    BINARY_DATA_DIR: z.string().optional(),
    BINARY_DATA_MAX_MB: z.coerce.number().int().min(1).max(10240).optional(),
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default("us-east-1"),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("true"),
    SCHEDULER: z.enum(["internal", "external"]).default("internal"),
    CRON_SECRET: z.string().min(16).optional(),
    UPDATE_CHECK: z.enum(["true", "false"]).default("true"),
    TEMPLATE_DIRECTORY_URL: z.string().optional(),
    INTERNAL_POLAR_ACCESS_TOKEN: z.string().optional(),
    INTERNAL_POLAR_WEBHOOK_SECRET: z.string().optional(),
    INTERNAL_POLAR_SERVER: z.enum(["sandbox", "production"]).default("production"),
    INTERNAL_POLAR_PRODUCT_BASIC_MONTHLY: z.string().optional(),
    INTERNAL_POLAR_PRODUCT_BASIC_YEARLY: z.string().optional(),
    INTERNAL_POLAR_PRODUCT_PRO_MONTHLY: z.string().optional(),
    INTERNAL_POLAR_PRODUCT_PRO_YEARLY: z.string().optional(),
    INTERNAL_POLAR_PRODUCT_SCALE_MONTHLY: z.string().optional(),
    INTERNAL_POLAR_PRODUCT_SCALE_YEARLY: z.string().optional(),
    AI_BASE_URL: z.url().optional(),
    AI_API_KEY: z.string().optional(),
    AI_MODEL: z.string().optional(),
    AI_DAILY_MESSAGE_LIMIT: z.coerce.number().int().min(1).max(100000).optional(),
    KEENABLE_API_KEY: z.string().optional(),
    INTERNAL_MAX_TOTAL_CONCURRENT_RUNS: z.coerce.number().int().min(1).max(1000).default(100),
  },

  /**
   * The prefix that client-side variables must have. This is enforced both at
   * a type-level and at runtime.
   */
  clientPrefix: "VITE_",

  client: {},

  /**
   * What object holds the environment variables at runtime. This is usually
   * `process.env` or `import.meta.env`.
   */
  runtimeEnv: process.env,

  /**
   * By default, this library will feed the environment variables directly to
   * the Zod validator.
   *
   * This means that if you have an empty string for a value that is supposed
   * to be a number (e.g. `PORT=` in a ".env" file), Zod will incorrectly flag
   * it as a type mismatch violation. Additionally, if you have an empty string
   * for a value that is supposed to be a string with a default value (e.g.
   * `DOMAIN=` in an ".env" file), the default value will never be applied.
   *
   * In order to solve these issues, we recommend that all new projects
   * explicitly specify this option as true.
   */
  emptyStringAsUndefined: true,
});
