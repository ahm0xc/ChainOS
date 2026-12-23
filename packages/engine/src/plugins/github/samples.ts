import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import type { reviewEvents } from "./input.ts";
import { shapeOf } from "./shape.ts";
import type { eventPresets } from "./webhook.ts";

type EventPreset = (typeof eventPresets)[number];

type ReviewEvent = (typeof reviewEvents)[number];

const repoUrl = "https://github.com/octocat/hello-world";

const headSha = "6dcb09b5b57875f334f61aebed695e2e4193db5e";

const mergeSha = "e5bd3914e2e596debea16f433f57875b5b90bcd6";

const parentSha = "1acc419d4d6a9ce985db7be48c6349a0475975b5";

function userOf(login: string, id: number): JsonRecord {
  return {
    login,
    id,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    html_url: `https://github.com/${login}`,
    type: "User",
    site_admin: false,
  };
}

const octocat = userOf("octocat", 1);

const hubot = userOf("hubot", 2);

function listOf(items: JsonRecord[]) {
  return { count: items.length, hasMore: false, items: items.map(shapeOf) };
}

const bugLabel: JsonRecord = {
  id: 208045946,
  name: "bug",
  color: "d73a4a",
  description: "Something isn't working",
  default: true,
};

const triageLabel: JsonRecord = {
  id: 208045947,
  name: "needs triage",
  color: "fbca04",
  description: "Waiting for someone to look at it",
  default: false,
};

const issue: JsonRecord = {
  id: 1001234567,
  number: 7,
  title: "Broken link on the home page",
  body: "The Docs link in the header goes to a 404 page.",
  state: "open",
  state_reason: null,
  locked: false,
  html_url: `${repoUrl}/issues/7`,
  user: hubot,
  labels: [bugLabel],
  assignees: [octocat],
  comments: 2,
  author_association: "CONTRIBUTOR",
  created_at: "2026-01-14T16:02:11Z",
  updated_at: "2026-01-15T09:30:00Z",
  closed_at: null,
};

const olderIssue: JsonRecord = {
  ...issue,
  id: 1001234321,
  number: 6,
  title: "Add a dark theme to the docs",
  body: "The docs are hard to read at night.",
  html_url: `${repoUrl}/issues/6`,
  labels: [triageLabel],
  assignees: [],
  comments: 0,
  created_at: "2026-01-12T11:45:20Z",
  updated_at: "2026-01-12T11:45:20Z",
};

const comment: JsonRecord = {
  id: 2345678901,
  body: "Thanks for the report. I can see the same thing.",
  html_url: `${repoUrl}/issues/7#issuecomment-2345678901`,
  user: octocat,
  author_association: "OWNER",
  created_at: "2026-01-15T09:30:00Z",
  updated_at: "2026-01-15T09:30:00Z",
};

const reply: JsonRecord = {
  ...comment,
  id: 2345679012,
  body: "Fixed in the fix-link branch.",
  html_url: `${repoUrl}/issues/7#issuecomment-2345679012`,
  user: hubot,
  author_association: "CONTRIBUTOR",
  created_at: "2026-01-15T10:05:42Z",
  updated_at: "2026-01-15T10:05:42Z",
};

const team: JsonRecord = {
  id: 1,
  name: "Frontend",
  slug: "frontend",
  description: "The people who look after the website.",
  privacy: "closed",
  permission: "push",
  html_url: "https://github.com/orgs/octocat/teams/frontend",
};

const pullSimple: JsonRecord = {
  id: 1987654321,
  number: 12,
  title: "Fix the broken link",
  body: "Points the Docs link in the header at the new docs site. Closes #7.",
  state: "open",
  locked: false,
  draft: false,
  html_url: `${repoUrl}/pull/12`,
  diff_url: `${repoUrl}/pull/12.diff`,
  patch_url: `${repoUrl}/pull/12.patch`,
  user: hubot,
  head: { label: "octocat:fix-link", ref: "fix-link", sha: headSha, user: octocat },
  base: { label: "octocat:main", ref: "main", sha: parentSha, user: octocat },
  labels: [bugLabel],
  assignees: [],
  requested_reviewers: [octocat],
  requested_teams: [],
  author_association: "CONTRIBUTOR",
  auto_merge: null,
  merge_commit_sha: mergeSha,
  created_at: "2026-01-15T10:02:37Z",
  updated_at: "2026-01-15T10:04:12Z",
  closed_at: null,
  merged_at: null,
};

const olderPullSimple: JsonRecord = {
  ...pullSimple,
  id: 1987650000,
  number: 11,
  title: "Add a dark theme to the docs",
  body: "Closes #6.",
  draft: true,
  html_url: `${repoUrl}/pull/11`,
  diff_url: `${repoUrl}/pull/11.diff`,
  patch_url: `${repoUrl}/pull/11.patch`,
  user: octocat,
  head: {
    label: "octocat:dark-docs",
    ref: "dark-docs",
    sha: "c5b97d5ae6c19d5c5df71a34c7fbeeda2479ccbc",
    user: octocat,
  },
  labels: [],
  requested_reviewers: [],
  merge_commit_sha: null,
  created_at: "2026-01-13T08:20:00Z",
  updated_at: "2026-01-13T08:20:00Z",
};

const pull: JsonRecord = {
  ...pullSimple,
  merged: false,
  mergeable: true,
  rebaseable: true,
  mergeable_state: "clean",
  merged_by: null,
  comments: 1,
  review_comments: 0,
  maintainer_can_modify: true,
  commits: 1,
  additions: 1,
  deletions: 1,
  changed_files: 1,
};

const changedFiles: JsonRecord[] = [
  {
    sha: "bbcd538c8e72b8c175046e27cc8f907076331401",
    filename: "src/components/header.tsx",
    status: "modified",
    additions: 1,
    deletions: 1,
    changes: 2,
    blob_url: `${repoUrl}/blob/${headSha}/src/components/header.tsx`,
    raw_url: `${repoUrl}/raw/${headSha}/src/components/header.tsx`,
    patch:
      '@@ -12,7 +12,7 @@ export function Header() {\n       <nav>\n         <a href="/">Home</a>\n-        <a href="/docs-old">Docs</a>\n+        <a href="/docs">Docs</a>\n       </nav>',
  },
];

function reviewOf(event: ReviewEvent): JsonRecord {
  const state =
    event === "APPROVE"
      ? "APPROVED"
      : event === "REQUEST_CHANGES"
        ? "CHANGES_REQUESTED"
        : "COMMENTED";
  return {
    id: 80,
    user: octocat,
    body: "Looks good. Thanks for fixing this.",
    state,
    html_url: `${repoUrl}/pull/12#pullrequestreview-80`,
    commit_id: headSha,
    author_association: "OWNER",
    submitted_at: "2026-01-15T10:20:05Z",
  };
}

const repository: JsonRecord = {
  id: 1296269,
  name: "hello-world",
  full_name: "octocat/hello-world",
  owner: octocat,
  private: false,
  html_url: repoUrl,
  description: "My first repository on GitHub.",
  fork: false,
  homepage: "https://example.com",
  language: "TypeScript",
  topics: ["automation", "docs"],
  visibility: "public",
  default_branch: "main",
  stargazers_count: 80,
  watchers_count: 80,
  forks_count: 9,
  open_issues_count: 4,
  archived: false,
  created_at: "2025-03-02T14:11:09Z",
  updated_at: "2026-01-15T09:30:00Z",
  pushed_at: "2026-01-15T10:02:30Z",
};

const branches: JsonRecord[] = [
  { name: "main", commit: { sha: parentSha }, protected: true },
  { name: "fix-link", commit: { sha: headSha }, protected: false },
];

function commitOf(sha: string, message: string, date: string, parent: string): JsonRecord {
  return {
    sha,
    html_url: `${repoUrl}/commit/${sha}`,
    commit: {
      author: { name: "Mona Octocat", email: "mona@example.com", date },
      committer: { name: "Mona Octocat", email: "mona@example.com", date },
      message,
      tree: { sha: "d23f6eedb1e1b9610bbc754ddb5197bfe7271223" },
      comment_count: 0,
    },
    author: octocat,
    committer: octocat,
    parents: [{ sha: parent, html_url: `${repoUrl}/commit/${parent}` }],
  };
}

const commits = [
  commitOf(headSha, "Fix the broken link", "2026-01-15T10:01:58Z", parentSha),
  commitOf(
    parentSha,
    "Update the readme",
    "2026-01-14T17:22:40Z",
    "7638417db6d59f3c431d3e1f261cc637155684cd",
  ),
];

const fileContent = "# Hello World\n\nA sample repository for trying out workflows.\n";

const file = {
  path: "docs/readme.md",
  name: "readme.md",
  sha: "3d21ec53a331a6f037a91c368710b99387d012c1",
  size: new TextEncoder().encode(fileContent).length,
  content: fileContent,
  htmlUrl: `${repoUrl}/blob/main/docs/readme.md`,
  downloadUrl: "https://raw.githubusercontent.com/octocat/hello-world/main/docs/readme.md",
} satisfies JsonValue;

const writtenFile = {
  created: true,
  path: "notes.txt",
  sha: "95b966ae1c166bd92f8ae7d1c313e738c731dfc3",
  htmlUrl: `${repoUrl}/blob/main/notes.txt`,
  commit: {
    sha: "7638417db6d59f3c431d3e1f261cc637155684cd",
    message: "Update notes",
    htmlUrl: `${repoUrl}/git/commit/7638417db6d59f3c431d3e1f261cc637155684cd`,
  },
} satisfies JsonValue;

const release: JsonRecord = {
  id: 190823412,
  tag_name: "v1.2.0",
  target_commitish: "main",
  name: "Version 1.2.0",
  body: "## What's changed\n* Fix the broken link by @hubot in #12",
  draft: false,
  prerelease: false,
  html_url: `${repoUrl}/releases/tag/v1.2.0`,
  author: octocat,
  assets: [],
  created_at: "2026-01-15T11:00:12Z",
  published_at: "2026-01-15T11:02:45Z",
};

const olderRelease: JsonRecord = {
  ...release,
  id: 187654321,
  tag_name: "v1.1.0",
  name: "Version 1.1.0",
  body: "## What's changed\n* Add search to the docs by @octocat in #9",
  html_url: `${repoUrl}/releases/tag/v1.1.0`,
  created_at: "2025-12-02T15:40:00Z",
  published_at: "2025-12-02T15:41:30Z",
};

const workflowRun: JsonRecord = {
  id: 30433642,
  name: "CI",
  display_title: "Fix the broken link",
  status: "completed",
  conclusion: "success",
  event: "push",
  head_branch: "fix-link",
  head_sha: headSha,
  path: ".github/workflows/ci.yml",
  run_number: 562,
  run_attempt: 1,
  workflow_id: 159038,
  check_suite_id: 42,
  html_url: `${repoUrl}/actions/runs/30433642`,
  pull_requests: [],
  actor: hubot,
  triggering_actor: hubot,
  created_at: "2026-01-15T10:02:35Z",
  updated_at: "2026-01-15T10:05:51Z",
  run_started_at: "2026-01-15T10:02:35Z",
};

const olderWorkflowRun: JsonRecord = {
  ...workflowRun,
  id: 30433120,
  display_title: "Update the readme",
  conclusion: "failure",
  head_branch: "main",
  head_sha: parentSha,
  run_number: 561,
  html_url: `${repoUrl}/actions/runs/30433120`,
  actor: octocat,
  triggering_actor: octocat,
  created_at: "2026-01-14T17:22:45Z",
  updated_at: "2026-01-14T17:25:02Z",
  run_started_at: "2026-01-14T17:22:45Z",
};

const pushedCommit: JsonRecord = {
  id: headSha,
  tree_id: "d23f6eedb1e1b9610bbc754ddb5197bfe7271223",
  distinct: true,
  message: "Fix the broken link",
  timestamp: "2026-01-15T10:01:58Z",
  url: `${repoUrl}/commit/${headSha}`,
  author: { name: "Hubot", email: "hubot@example.com", username: "hubot" },
  committer: { name: "Hubot", email: "hubot@example.com", username: "hubot" },
  added: [],
  removed: [],
  modified: ["src/components/header.tsx"],
};

const presetPayloads: Record<EventPreset, { event: string; body: JsonRecord }> = {
  all: { event: "issues", body: { action: "opened", issue } },
  custom: { event: "issues", body: { action: "opened", issue } },
  issues: { event: "issues", body: { action: "opened", issue } },
  pull_requests: {
    event: "pull_request",
    body: { action: "opened", number: 12, pull_request: { ...pull, mergeable: null } },
  },
  push: {
    event: "push",
    body: {
      ref: "refs/heads/fix-link",
      before: parentSha,
      after: headSha,
      created: false,
      deleted: false,
      forced: false,
      base_ref: null,
      compare: `${repoUrl}/compare/${parentSha.slice(0, 12)}...${headSha.slice(0, 12)}`,
      commits: [pushedCommit],
      head_commit: pushedCommit,
      pusher: { name: "hubot", email: "hubot@example.com" },
    },
  },
  releases: { event: "release", body: { action: "published", release } },
  workflow_runs: {
    event: "workflow_run",
    body: {
      action: "completed",
      workflow_run: workflowRun,
      workflow: {
        id: 159038,
        name: "CI",
        path: ".github/workflows/ci.yml",
        state: "active",
        html_url: `${repoUrl}/blob/main/.github/workflows/ci.yml`,
        badge_url: `${repoUrl}/workflows/CI/badge.svg`,
        created_at: "2025-03-02T14:20:00Z",
        updated_at: "2025-03-02T14:20:00Z",
      },
    },
  },
};

function eventOf(preset: EventPreset) {
  const { event, body } = presetPayloads[preset];
  const sender = event === "issues" || event === "pull_request" ? hubot : octocat;
  const payload: JsonRecord = { ...body, repository, sender };
  return {
    event,
    action: typeof payload.action === "string" ? payload.action : null,
    id: "72d3162e-cc78-11e3-81ab-4c9367dc0958",
    repository: "octocat/hello-world",
    sender: typeof sender.login === "string" ? sender.login : null,
    data: shapeOf(payload),
    payload,
  };
}

export const githubSamples = {
  event: (config: { events: EventPreset }) => eventOf(config.events),
  issue: shapeOf(issue),
  issueList: listOf([issue, olderIssue]),
  labelList: { count: 2, items: [bugLabel, triageLabel].map(shapeOf) },
  removeLabel: { removed: true, count: 1, items: [shapeOf(bugLabel)] },
  comment: shapeOf(comment),
  commentList: listOf([comment, reply]),
  pull: shapeOf(pull),
  pullList: listOf([pullSimple, olderPullSimple]),
  changedFileList: listOf(changedFiles),
  reviewRequest: shapeOf({ ...pullSimple, requested_teams: [team] }),
  review: (config: { event: ReviewEvent }) => shapeOf(reviewOf(config.event)),
  merge: { sha: mergeSha, merged: true, message: "Pull Request successfully merged" },
  repository: shapeOf(repository),
  branchList: listOf(branches),
  commitList: listOf(commits),
  file,
  writtenFile,
  release: shapeOf(release),
  releaseList: listOf([release, olderRelease]),
  runWorkflow: { started: true, workflow: "deploy.yml", ref: "main" },
  workflowRun: shapeOf(workflowRun),
  workflowRunList: listOf([workflowRun, olderWorkflowRun]),
  rerun: { rerun: true, runId: 30433642 },
  cancel: { cancelled: true, runId: 30433642 },
} satisfies Record<string, JsonValue | ((config: never) => JsonValue)>;
