import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const isoExample = "2026-01-15T09:30:00.000Z";

const deploymentIdExample = "dpl_8f2Kq1ZxYw3VbNcM";

const projectIdExample = "prj_12HKQaOmR5t5Uy6vdcQsNIiZgHGB";

const targetOutput = out.string("Where it deploys to: production or preview.", "production");

const branchOutput = out.nullable(out.string("The git branch that was deployed.", "main"));

const commitShaOutput = out.nullable(
  out.string("The commit that was deployed.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
);

const commitMessageOutput = out.nullable(
  out.string("The message of that commit.", "Fix the pricing link"),
);

function listOutputOf(item: OutputShape, description: string) {
  return out.object(
    {
      count: out.number("How many items are in the list.", 2),
      hasMore: out.boolean("Whether Vercel has more than the most results asked for."),
      items: out.list(item, description),
    },
    description,
  );
}

const eventFields = {
  type: out.string("The name of the event.", "deployment.succeeded"),
  id: out.nullable(out.string("The ID of this delivery. Use it to skip repeats.", "uev_7hQ2mN")),
  eventAt: out.nullable(out.string("When the event happened.", isoExample)),
  teamId: out.nullable(out.string("The ID of the team the event belongs to.", "team_a1B2c3D4")),
  userId: out.nullable(out.string("The ID of the person who caused the event.", "usr_z9Y8x7W6")),
  projectId: out.nullable(
    out.string("The ID of the project the event is about.", projectIdExample),
  ),
};

const fullEventOutput = out.record("The full event exactly as Vercel sent it.", {
  type: out.string("The name of the event.", "deployment.succeeded"),
  id: out.optional(out.string("The ID of this delivery.", "uev_7hQ2mN")),
  createdAt: out.optional(out.number("When the event happened, in milliseconds.", 1768469400000)),
  payload: out.optional(out.record("The details of the event as Vercel sent them.")),
});

export const deploymentEventOutput = out.object({
  ...eventFields,
  status: out.string(
    "What happened: created, succeeded, error, canceled, promoted or rollback.",
    "succeeded",
  ),
  deployment: out.object(
    {
      id: out.nullable(out.string("The ID of the deployment.", deploymentIdExample)),
      name: out.nullable(out.string("The name of the project.", "storefront")),
      url: out.nullable(
        out.string("The address of the deployment.", "https://storefront-8f2kq1zx.vercel.app"),
      ),
      inspectorUrl: out.nullable(
        out.string(
          "The page of the deployment in the Vercel dashboard.",
          "https://vercel.com/acme/storefront/8f2Kq1ZxYw3VbNcM",
        ),
      ),
      target: targetOutput,
      branch: branchOutput,
      commitSha: commitShaOutput,
      commitMessage: commitMessageOutput,
      commitAuthor: out.nullable(out.string("The person who wrote that commit.", "Ada Lovelace")),
    },
    "The deployment the event is about. A rollback has only the id, url and target of the deployment being restored.",
  ),
  data: out.record("The details of the event as Vercel sent them.", {
    deployment: out.optional(out.record("The deployment as Vercel sent it.")),
    links: out.optional(out.record("Links to the deployment and the project in the dashboard.")),
    target: out.optional(out.nullable(out.string("The target as Vercel sent it.", "production"))),
    regions: out.optional(out.list(out.string(), "The regions of the deployment.")),
    fromDeploymentId: out.optional(
      out.string("For a rollback, the deployment being replaced.", "dpl_3mPq7RsT"),
    ),
    toDeploymentId: out.optional(
      out.string("For a rollback, the deployment being restored.", deploymentIdExample),
    ),
  }),
  event: fullEventOutput,
});

export const eventOutput = out.object({
  ...eventFields,
  type: out.string("The name of the event.", "project.created"),
  data: out.record("The details of the event as Vercel sent them.", {
    project: out.optional(
      out.record("The project the event is about.", {
        id: out.optional(out.string("The ID of the project.", projectIdExample)),
        name: out.optional(out.string("The name of the project.", "storefront")),
      }),
    ),
    domain: out.optional(
      out.record("The domain the event is about.", {
        name: out.optional(out.string("The domain name.", "example.com")),
      }),
    ),
  }),
  event: fullEventOutput,
});

export const deploymentOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the deployment.", deploymentIdExample)),
    name: out.nullable(out.string("The name of the project.", "storefront")),
    url: out.nullable(
      out.string("The address of the deployment.", "https://storefront-8f2kq1zx.vercel.app"),
    ),
    state: out.nullable(
      out.string("QUEUED, INITIALIZING, BUILDING, READY, ERROR or CANCELED.", "READY"),
    ),
    target: targetOutput,
    projectId: out.nullable(out.string("The ID of the project.", projectIdExample)),
    inspectorUrl: out.nullable(
      out.string(
        "The page of the deployment in the Vercel dashboard.",
        "https://vercel.com/acme/storefront/8f2Kq1ZxYw3VbNcM",
      ),
    ),
    branch: branchOutput,
    commitSha: commitShaOutput,
    commitMessage: commitMessageOutput,
    creator: out.nullable(out.string("The username of the person who deployed.", "ada")),
    createdAt: out.nullable(out.string("When the deployment was created.", isoExample)),
    readyAt: out.nullable(out.string("When the deployment became ready.", isoExample)),
    errorMessage: out.nullable(
      out.string("Why the deployment failed.", 'Command "bun run build" exited with 1'),
    ),
    aliases: out.list(out.string(), "The addresses that point at the deployment."),
    meta: out.record("The metadata of the deployment, such as the git details."),
  },
  "The deployment.",
);

export const deploymentListOutput = listOutputOf(
  deploymentOutput,
  "The deployments that were found, newest first.",
);

export const projectOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the project.", projectIdExample)),
    name: out.nullable(out.string("The name of the project.", "storefront")),
    framework: out.nullable(out.string("The framework of the project.", "nextjs")),
    nodeVersion: out.nullable(out.string("The Node.js version the project builds with.", "22.x")),
    gitProvider: out.nullable(out.string("Where the repository lives.", "github")),
    repository: out.nullable(out.string("The connected repository.", "acme/storefront")),
    productionBranch: out.nullable(out.string("The branch that deploys to production.", "main")),
    createdAt: out.nullable(out.string("When the project was created.", isoExample)),
    updatedAt: out.nullable(out.string("When the project last changed.", isoExample)),
  },
  "The project.",
);

export const projectListOutput = listOutputOf(projectOutput, "The projects that were found.");

export const promoteOutput = out.object({
  promoted: out.boolean("Whether Vercel accepted the request."),
  deploymentId: out.string("The ID of the deployment.", deploymentIdExample),
  projectId: out.string("The ID of the project.", projectIdExample),
});
