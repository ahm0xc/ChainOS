import { sql } from "drizzle-orm";

import { run } from "~/lib/db/schema";

// SQLite only uses the partial index run_unfinished_idx when a query repeats the condition the index was made with.
export const isUnfinished = sql`${run.status} in ('queued', 'running')`;
