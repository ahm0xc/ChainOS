import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import { deploymentShapeOf, projectShapeOf } from "./shape.ts";
import { deploymentPayloadOf, eventPayloadOf } from "./webhook.ts";

const projectId = "prj_12HKQaOmR5t5Uy6vdcQsNIiZgHGB";

const deploymentId = "dpl_8f2Kq1ZxYw3VbNcM";

const meta: JsonRecord = {
  githubCommitRef: "main",
  githubCommitSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
  githubCommitMessage: "Fix the pricing link",
  githubCommitAuthorName: "Ada Lovelace",
  githubOrg: "acme",
  githubRepo: "storefront",
};

const deployment: JsonRecord = {
  id: deploymentId,
  name: "storefront",
  url: "storefront-8f2kq1zx.vercel.app",
  readyState: "READY",
  target: "production",
  projectId,
  inspectorUrl: "https://vercel.com/acme/storefront/8f2Kq1ZxYw3VbNcM",
  meta,
  creator: { uid: "usr_z9Y8x7W6", username: "ada" },
  createdAt: 1768469400000,
  ready: 1768469460000,
  alias: ["storefront.example.com"],
};

const previewDeployment: JsonRecord = {
  ...deployment,
  id: "dpl_3mPq7RsTuV5wXyZa",
  url: "storefront-git-fix-link-acme.vercel.app",
  readyState: "ERROR",
  target: null,
  inspectorUrl: "https://vercel.com/acme/storefront/3mPq7RsTuV5wXyZa",
  meta: { ...meta, githubCommitRef: "fix-link", githubCommitMessage: "Try a new checkout" },
  createdAt: 1768465800000,
  ready: null,
  errorMessage: 'Command "bun run build" exited with 1',
  alias: [],
};

const project: JsonRecord = {
  id: projectId,
  name: "storefront",
  framework: "nextjs",
  nodeVersion: "22.x",
  link: { type: "github", org: "acme", repo: "storefront", productionBranch: "main" },
  createdAt: 1740924669000,
  updatedAt: 1768469400000,
};

const docsProject: JsonRecord = {
  ...project,
  id: "prj_7Yt2LmN4pQ8rS1uVwX3zA5bC6dE9",
  name: "docs",
  framework: "astro",
  link: { type: "github", org: "acme", repo: "docs", productionBranch: "main" },
};

const deploymentEvent: JsonRecord = {
  type: "deployment.succeeded",
  id: "uev_7hQ2mN",
  createdAt: 1768469460000,
  region: "iad1",
  payload: {
    team: { id: "team_a1B2c3D4" },
    user: { id: "usr_z9Y8x7W6" },
    deployment: {
      id: deploymentId,
      name: "storefront",
      url: "storefront-8f2kq1zx.vercel.app",
      meta,
    },
    links: {
      deployment: "https://vercel.com/acme/storefront/8f2Kq1ZxYw3VbNcM",
      project: "https://vercel.com/acme/storefront",
    },
    target: "production",
    project: { id: projectId },
    plan: "pro",
    regions: ["iad1"],
  },
};

const projectEvent: JsonRecord = {
  type: "project.created",
  id: "uev_4kT9pL",
  createdAt: 1768469400000,
  region: "iad1",
  payload: {
    team: { id: "team_a1B2c3D4" },
    user: { id: "usr_z9Y8x7W6" },
    project: { id: projectId, name: "storefront" },
  },
};

function listOf(items: JsonValue[]): JsonValue {
  return { count: items.length, hasMore: false, items };
}

export const vercelSamples = {
  deploymentEvent: deploymentPayloadOf(deploymentEvent),
  event: eventPayloadOf(projectEvent),
  deployment: deploymentShapeOf(deployment),
  deploymentList: listOf([deploymentShapeOf(deployment), deploymentShapeOf(previewDeployment)]),
  project: projectShapeOf(project),
  projectList: listOf([projectShapeOf(project), projectShapeOf(docsProject)]),
  promote: { promoted: true, deploymentId, projectId },
} satisfies Record<string, JsonValue>;
