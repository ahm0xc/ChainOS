# Cloud billing (internal)

ChainOS Cloud charges for plans through [Polar](https://polar.sh). The integration lives in `src/lib/billing` and is added to Better Auth in `src/lib/auth/index.ts`.

Billing is only for the hosted cloud. It is off unless the access token, the webhook secret and all six product ids below are set. When any of them is missing, the Polar plugin is not loaded, no Polar requests are made, and self-hosted installs behave exactly as before. These variables are not listed in `.env.example`, the docs, `docker-compose.yml` or `render.yaml` on purpose.

## Environment variables

| Name                                   | Required | What it is                                                    | Where to find it in Polar                        |
| -------------------------------------- | -------- | ------------------------------------------------------------- | ------------------------------------------------ |
| `INTERNAL_POLAR_ACCESS_TOKEN`          | Yes      | Organization access token used by the server                  | Settings, Developers, New token                  |
| `INTERNAL_POLAR_WEBHOOK_SECRET`        | Yes      | Secret used to verify webhook signatures                      | Settings, Webhooks, the endpoint's secret        |
| `INTERNAL_POLAR_PRODUCT_BASIC_MONTHLY` | Yes      | Product id of Basic Monthly                                   | Products, open the product, copy its id          |
| `INTERNAL_POLAR_PRODUCT_BASIC_YEARLY`  | Yes      | Product id of Basic Yearly                                    | Products, open the product, copy its id          |
| `INTERNAL_POLAR_PRODUCT_PRO_MONTHLY`   | Yes      | Product id of Pro Monthly                                     | Products, open the product, copy its id          |
| `INTERNAL_POLAR_PRODUCT_PRO_YEARLY`    | Yes      | Product id of Pro Yearly                                      | Products, open the product, copy its id          |
| `INTERNAL_POLAR_PRODUCT_SCALE_MONTHLY` | Yes      | Product id of Scale Monthly                                   | Products, open the product, copy its id          |
| `INTERNAL_POLAR_PRODUCT_SCALE_YEARLY`  | Yes      | Product id of Scale Yearly                                    | Products, open the product, copy its id          |
| `INTERNAL_POLAR_SERVER`                | No       | `sandbox` or `production`. Defaults to `production`           | Use `sandbox` with a token from sandbox.polar.sh |
| `INTERNAL_MAX_TOTAL_CONCURRENT_RUNS`   | No       | Runs allowed at once across all users, 1 to 1000. Default 100 | Not a Polar value                                |

## Polar setup

This already exists in the Polar organization:

- One meter named "Workflow runs" that counts events named `workflow_run`.
- Products: Free, Basic Monthly, Basic Yearly, Pro Monthly, Pro Yearly, Scale Monthly and Scale Yearly.
- The yearly products use a separate meter cycle of one month, so usage resets monthly while the subscription renews yearly.

Register this webhook endpoint in Polar, subscribed to the `customer.state_changed` event:

```
<BETTER_AUTH_URL>/api/auth/polar/webhooks
```

New users get a Polar customer at sign up, with the ChainOS user id as its external id. Users created before billing was turned on have no Polar customer until they check out.

## Plans

| Plan  | Monthly | Yearly | Runs per month | Active workflows | Concurrent runs | Min schedule interval | Run history | Overage per 1,000 runs |
| ----- | ------- | ------ | -------------- | ---------------- | --------------- | --------------------- | ----------- | ---------------------- |
| Free  | $0      | $0     | 500            | 3                | 1               | 15 min                | 3 days      | None                   |
| Basic | $12     | $120   | 10,000         | 20               | 5               | 1 min                 | 14 days     | $1.50                  |
| Pro   | $29     | $290   | 50,000         | Unlimited        | 20              | 1 min                 | 30 days     | $1.00                  |
| Scale | $99     | $990   | 250,000        | Unlimited        | 50              | 1 min                 | 90 days     | $0.60                  |

The source of truth is `src/lib/billing/plans.ts`.

## Database

`billing_account`, one row per user who has chosen a plan:

| Column                  | Type                   | Notes                                             |
| ----------------------- | ---------------------- | ------------------------------------------------- |
| `user_id`               | text, primary key      | References `user.id`, deleted with the user       |
| `plan`                  | text, not null         | `free`, `basic`, `pro` or `scale`. Default `free` |
| `interval`              | text                   | `month` or `year`, empty on Free                  |
| `polar_subscription_id` | text                   | Active Polar subscription                         |
| `subscription_status`   | text                   | Status from Polar, such as `active` or `trialing` |
| `current_period_end`    | integer (timestamp ms) | End of the current billing period                 |
| `created_at`            | integer (timestamp ms) |                                                   |
| `updated_at`            | integer (timestamp ms) |                                                   |

A missing row means the user has not chosen a plan yet, and the paywall is shown. A row with plan `free` means they chose Free. When a paid subscription ends, the row goes back to `free` and the subscription columns are cleared.

`billing_usage`, runs counted per user per calendar month:

| Column    | Type              | Notes                                       |
| --------- | ----------------- | ------------------------------------------- |
| `user_id` | text              | References `user.id`, deleted with the user |
| `period`  | text              | UTC month, `YYYY-MM`                        |
| `runs`    | integer, not null | Default 0                                   |

The primary key is (`user_id`, `period`).

## Enforcement

Limits apply only when billing is enabled. Self-hosted installs keep `MAX_CONCURRENT_RUNS`, `MAX_QUEUED_RUNS_PER_WORKFLOW` and the retention settings exactly as before. The code is in `src/lib/billing/limits.ts` and `src/lib/billing/usage-events.ts`. A user without a `billing_account` row is treated as Free.

### What counts as a run

A run counts when it is queued from a top-level trigger: webhook, form, schedule, manual or test run from the editor, and MCP `run_workflow`. Test webhooks, test forms and draft runs count too. A workflow called from another workflow does not count: it runs inline as a child of its parent and is never queued. The run is counted in `billing_usage` for the owner of the project right after the run row is inserted, so it counts even if it later fails or is canceled.

### Limits

- **Runs per month.** Free stops at `runsPerMonth`. Before queuing, `checkRunAllowance` reads the owner's plan and this month's count in one query and throws a `RunLimitError` when a Free owner is at the limit. A webhook then answers 429 with a JSON error. A form returns the limit message. The scheduler skips that tick and the schedule still moves to its next time. Manual, test and MCP runs show "You have used all 500 runs included in the Free plan this month. Upgrade your plan to keep running workflows." Paid plans are never blocked, and runs past the included amount are billed as overage by Polar. Requests that arrive at the same moment can go a few runs past the Free limit.
- **Concurrent runs.** The worker runs at most `INTERNAL_MAX_TOTAL_CONCURRENT_RUNS` at once across all users, and `MAX_CONCURRENT_RUNS` is ignored. It claims the oldest queued run whose owner has fewer running top-level runs than the plan's `concurrentRuns`, in one SQL statement, so a busy user at the head of the queue does not hold up others. Child runs are not counted, because they run inside their parent's slot.
- **Active workflows.** Turning a workflow on fails with "Your plan allows N active workflows. Turn one off or upgrade your plan." when the owner already has that many active workflows that are not in the trash. Workflows that are already on stay on after a downgrade.
- **Schedule interval.** When a schedule fires, its next time is pushed to at least `minScheduleIntervalMinutes` after the moment it fired. Changing a schedule's cron applies the same rule from its last run. The cron itself is not validated.
- **Run history.** Hourly maintenance deletes finished runs older than the shorter of the owner's run retention setting and the plan's `runHistoryDays`. Steps are removed with the run, and any stored files are cleared by the existing file sweep.

### Usage events

For paid plans, each counted run also sends a `workflow_run` event to Polar with `external_customer_id` set to the user id and `external_id` set to the run id, so Polar ignores duplicates. Events are kept in memory and sent in batches of up to 100, every 5 seconds or as soon as 100 are waiting. A failed batch is logged and tried once more. At most 10,000 events are kept, and the oldest are dropped with a warning past that. Events still in memory are lost if the server stops or crashes, so Polar can undercount a few seconds of runs. `billing_usage` is written to the database and is not affected.
