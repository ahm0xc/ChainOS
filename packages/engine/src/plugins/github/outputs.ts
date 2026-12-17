import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import type { eventPresets } from "./webhook.ts";

type EventPreset = (typeof eventPresets)[number];

const exampleTime = "2026-01-15T09:30:00Z";

function userOutput(description: string) {
  return out.record(description, {
    login: out.string("The GitHub username.", "octocat"),
  });
}

function listOf(item: OutputShape, description: string) {
  return out.object({
    count: out.number("How many items were returned.", 2),
    hasMore: out.boolean("Whether GitHub has more results than the limit asked for."),
    items: out.list(item, description),
  });
}

const labelOutput = out.record("A label.", {
  id: out.number("The ID of the label.", 208045946),
  name: out.string("The name of the label.", "bug"),
  color: out.string("The colour of the label as a hex code.", "d73a4a"),
  description: out.nullable(out.string("The description of the label.")),
});

const issueFields = {
  number: out.number("The issue number.", 7),
  title: out.string("The title of the issue.", "Broken link on the home page"),
  body: out.nullable(out.string("The text of the issue.")),
  state: out.string("Whether the issue is open or closed.", "open"),
  stateReason: out.nullable(
    out.string("Why the issue was closed or reopened, such as completed.", "completed"),
  ),
  htmlUrl: out.string(
    "The link to the issue on GitHub.",
    "https://github.com/octocat/hello-world/issues/7",
  ),
  user: userOutput("The person who opened the issue."),
  labels: out.list(
    out.record("A label.", { name: out.string("The name of the label.", "bug") }),
    "The labels on the issue.",
  ),
  assignees: out.list(
    userOutput("A person the issue is assigned to."),
    "The people the issue is assigned to.",
  ),
  comments: out.number("How many comments the issue has.", 3),
  createdAt: out.string("When the issue was opened.", exampleTime),
  updatedAt: out.string("When the issue last changed.", exampleTime),
  closedAt: out.nullable(out.string("When the issue was closed.", exampleTime)),
};

export const issueOutput = out.record("An issue.", issueFields);

export const issueListOutput = listOf(issueOutput, "The issues that were found.");

const pullListFields = {
  number: out.number("The pull request number.", 12),
  title: out.string("The title of the pull request.", "Fix the broken link"),
  body: out.nullable(out.string("The description of the pull request.")),
  state: out.string("Whether the pull request is open or closed.", "open"),
  draft: out.boolean("Whether the pull request is a draft."),
  htmlUrl: out.string(
    "The link to the pull request on GitHub.",
    "https://github.com/octocat/hello-world/pull/12",
  ),
  user: userOutput("The person who opened the pull request."),
  head: out.record("The branch with the changes.", {
    ref: out.string("The name of the source branch.", "fix-link"),
    sha: out.string(
      "The latest commit on the source branch.",
      "6dcb09b5b57875f334f61aebed695e2e4193db5e",
    ),
  }),
  base: out.record("The branch the changes go into.", {
    ref: out.string("The name of the target branch.", "main"),
  }),
  labels: out.list(
    out.record("A label.", { name: out.string("The name of the label.", "bug") }),
    "The labels on the pull request.",
  ),
  requestedReviewers: out.list(
    userOutput("A person asked to review."),
    "The people asked to review the pull request.",
  ),
  createdAt: out.string("When the pull request was opened.", exampleTime),
  updatedAt: out.string("When the pull request last changed.", exampleTime),
  closedAt: out.nullable(out.string("When the pull request was closed.", exampleTime)),
  mergedAt: out.nullable(out.string("When the pull request was merged.", exampleTime)),
};

const pullListItemOutput = out.record("A pull request.", pullListFields);

export const pullOutput = out.record("A pull request.", {
  ...pullListFields,
  merged: out.boolean("Whether the pull request has been merged."),
  mergeable: out.nullable(
    out.boolean("Whether it can be merged. Empty while GitHub is still working it out."),
  ),
  additions: out.number("How many lines were added.", 24),
  deletions: out.number("How many lines were removed.", 3),
  changedFiles: out.number("How many files were changed.", 2),
});

export const pullListOutput = listOf(pullListItemOutput, "The pull requests that were found.");

export const reviewRequestOutput = out.record("The pull request.", {
  ...pullListFields,
  requestedTeams: out.list(
    out.record("A team asked to review."),
    "The teams asked to review the pull request.",
  ),
});

export const changedFileListOutput = listOf(
  out.record("A changed file.", {
    filename: out.string("The path of the file.", "docs/readme.md"),
    status: out.string(
      "What happened to the file: added, modified, removed or renamed.",
      "modified",
    ),
    additions: out.number("How many lines were added.", 10),
    deletions: out.number("How many lines were removed.", 2),
    changes: out.number("How many lines changed in total.", 12),
    patch: out.optional(
      out.string("The changes as a diff. Missing for binary and very large files."),
    ),
    blobUrl: out.string(
      "The link to the file on GitHub.",
      "https://github.com/octocat/hello-world/blob/6dcb09b/docs/readme.md",
    ),
    rawUrl: out.string(
      "The link to the plain contents of the file.",
      "https://github.com/octocat/hello-world/raw/6dcb09b/docs/readme.md",
    ),
  }),
  "The files the pull request changes.",
);

export const reviewOutput = out.record("The review.", {
  id: out.number("The ID of the review.", 80),
  state: out.string("The outcome: APPROVED, CHANGES_REQUESTED or COMMENTED.", "APPROVED"),
  body: out.string("The comment left with the review."),
  htmlUrl: out.string(
    "The link to the review on GitHub.",
    "https://github.com/octocat/hello-world/pull/12#pullrequestreview-80",
  ),
  user: userOutput("The person who wrote the review."),
  commitId: out.string("The commit that was reviewed.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
  submittedAt: out.string("When the review was sent.", exampleTime),
});

export const mergeOutput = out.record("The result of the merge.", {
  merged: out.boolean("Whether the pull request was merged."),
  sha: out.string("The commit the merge made.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
  message: out.string("What GitHub said about the merge.", "Pull Request successfully merged"),
});

export const labelListOutput = out.object({
  count: out.number("How many labels are on the issue or pull request now.", 2),
  items: out.list(labelOutput, "All labels now on the issue or pull request."),
});

export const removeLabelOutput = out.object({
  removed: out.boolean("Whether the label was removed. False when it was not there."),
  count: out.number("How many labels remain.", 1),
  items: out.list(labelOutput, "The labels that remain when one was removed."),
});

export const commentOutput = out.record("A comment.", {
  id: out.number("The ID of the comment.", 1001),
  body: out.string("The text of the comment."),
  htmlUrl: out.string(
    "The link to the comment on GitHub.",
    "https://github.com/octocat/hello-world/issues/7#issuecomment-1001",
  ),
  user: userOutput("The person who wrote the comment."),
  createdAt: out.string("When the comment was written.", exampleTime),
  updatedAt: out.string("When the comment last changed.", exampleTime),
});

export const commentListOutput = listOf(commentOutput, "The comments that were found.");

export const repositoryOutput = out.record("A repository.", {
  id: out.number("The ID of the repository.", 1296269),
  name: out.string("The name of the repository.", "hello-world"),
  fullName: out.string("The owner and the name.", "octocat/hello-world"),
  description: out.nullable(out.string("The description of the repository.")),
  private: out.boolean("Whether the repository is private."),
  htmlUrl: out.string(
    "The link to the repository on GitHub.",
    "https://github.com/octocat/hello-world",
  ),
  defaultBranch: out.string("The name of the main branch.", "main"),
  owner: userOutput("The account that owns the repository."),
  language: out.nullable(out.string("The main programming language.", "TypeScript")),
  topics: out.list(out.string("A topic.", "automation"), "The topics set on the repository."),
  stargazersCount: out.number("How many stars the repository has.", 80),
  forksCount: out.number("How many forks the repository has.", 9),
  openIssuesCount: out.number("How many issues and pull requests are open.", 4),
  archived: out.boolean("Whether the repository is archived."),
  createdAt: out.string("When the repository was created.", exampleTime),
  updatedAt: out.string("When the repository last changed.", exampleTime),
  pushedAt: out.string("When code was last pushed.", exampleTime),
});

export const branchListOutput = listOf(
  out.record("A branch.", {
    name: out.string("The name of the branch.", "main"),
    protected: out.boolean("Whether the branch is protected."),
    commit: out.record("The latest commit on the branch.", {
      sha: out.string("The ID of the commit.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
    }),
  }),
  "The branches that were found.",
);

export const commitListOutput = listOf(
  out.record("A commit.", {
    sha: out.string("The ID of the commit.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
    htmlUrl: out.string(
      "The link to the commit on GitHub.",
      "https://github.com/octocat/hello-world/commit/6dcb09b5b57875f334f61aebed695e2e4193db5e",
    ),
    commit: out.record("The details of the commit.", {
      message: out.string("The commit message.", "Fix the broken link"),
      author: out.record("Who wrote the commit, as recorded in git.", {
        name: out.string("The name of the author.", "Mona Octocat"),
        email: out.string("The email of the author.", "mona@example.com"),
        date: out.string("When the commit was written.", exampleTime),
      }),
    }),
    author: out.nullable(userOutput("The GitHub account of the author, when GitHub knows it.")),
    parents: out.list(out.record("A parent commit."), "The commits this one follows."),
  }),
  "The commits that were found.",
);

export const fileOutput = out.object({
  path: out.nullable(out.string("The path of the file in the repository.", "docs/readme.md")),
  name: out.nullable(out.string("The name of the file.", "readme.md")),
  sha: out.nullable(
    out.string("The ID of this version of the file.", "3d21ec53a331a6f037a91c368710b99387d012c1"),
  ),
  size: out.nullable(out.number("The size of the file in bytes.", 1024)),
  content: out.string("The text of the file."),
  htmlUrl: out.nullable(
    out.string(
      "The link to the file on GitHub.",
      "https://github.com/octocat/hello-world/blob/main/docs/readme.md",
    ),
  ),
  downloadUrl: out.nullable(
    out.string(
      "The link to the plain contents of the file.",
      "https://raw.githubusercontent.com/octocat/hello-world/main/docs/readme.md",
    ),
  ),
});

export const writeFileOutput = out.object({
  created: out.boolean("Whether the file is new. False when an existing file was replaced."),
  path: out.nullable(out.string("The path of the file in the repository.", "notes.txt")),
  sha: out.nullable(
    out.string(
      "The ID of the new version of the file.",
      "3d21ec53a331a6f037a91c368710b99387d012c1",
    ),
  ),
  htmlUrl: out.nullable(
    out.string(
      "The link to the file on GitHub.",
      "https://github.com/octocat/hello-world/blob/main/notes.txt",
    ),
  ),
  commit: out.object(
    {
      sha: out.nullable(
        out.string("The ID of the commit.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
      ),
      message: out.nullable(out.string("The commit message.", "Update notes")),
      htmlUrl: out.nullable(
        out.string(
          "The link to the commit on GitHub.",
          "https://github.com/octocat/hello-world/commit/6dcb09b5b57875f334f61aebed695e2e4193db5e",
        ),
      ),
    },
    "The commit that saved the file.",
  ),
});

export const releaseOutput = out.record("A release.", {
  id: out.number("The ID of the release.", 1),
  tagName: out.string("The tag of the release.", "v1.0.0"),
  name: out.nullable(out.string("The title of the release.", "Version 1.0.0")),
  body: out.nullable(out.string("The release notes.")),
  draft: out.boolean("Whether the release is a draft."),
  prerelease: out.boolean("Whether the release is marked as a pre-release."),
  htmlUrl: out.string(
    "The link to the release on GitHub.",
    "https://github.com/octocat/hello-world/releases/tag/v1.0.0",
  ),
  targetCommitish: out.string("The branch or commit the tag points at.", "main"),
  author: userOutput("The person who made the release."),
  assets: out.list(out.record("A file attached to the release."), "The files attached."),
  createdAt: out.string("When the release was created.", exampleTime),
  publishedAt: out.nullable(out.string("When the release was published.", exampleTime)),
});

export const releaseListOutput = listOf(releaseOutput, "The releases that were found.");

export const workflowRunOutput = out.record("A workflow run.", {
  id: out.number("The ID of the run.", 30433642),
  name: out.nullable(out.string("The name of the workflow.", "CI")),
  displayTitle: out.string("The title shown for the run.", "Fix the broken link"),
  status: out.string("Where the run is: queued, in_progress or completed.", "completed"),
  conclusion: out.nullable(
    out.string(
      "How the run ended, such as success or failure. Empty until it finishes.",
      "success",
    ),
  ),
  event: out.string("What started the run, such as push.", "push"),
  headBranch: out.nullable(out.string("The branch the run is for.", "main")),
  headSha: out.string("The commit the run is for.", "6dcb09b5b57875f334f61aebed695e2e4193db5e"),
  runNumber: out.number("The number of the run within its workflow.", 562),
  runAttempt: out.number("Which attempt this is.", 1),
  htmlUrl: out.string(
    "The link to the run on GitHub.",
    "https://github.com/octocat/hello-world/actions/runs/30433642",
  ),
  actor: userOutput("The person who started the run."),
  createdAt: out.string("When the run was created.", exampleTime),
  updatedAt: out.string("When the run last changed.", exampleTime),
  runStartedAt: out.string("When the run started.", exampleTime),
});

export const workflowRunListOutput = listOf(workflowRunOutput, "The runs that were found.");

export const runWorkflowOutput = out.object({
  started: out.boolean("Always true when GitHub accepted the request."),
  workflow: out.string("The workflow file name or ID that was started.", "deploy.yml"),
  ref: out.string("The branch or tag the workflow runs on.", "main"),
});

export const rerunOutput = out.object({
  rerun: out.boolean("Always true when GitHub accepted the request."),
  runId: out.number("The ID of the run.", 30433642),
});

export const cancelOutput = out.object({
  cancelled: out.boolean("Always true when GitHub accepted the request."),
  runId: out.number("The ID of the run.", 30433642),
});

const pushedCommitsOutput = out.list(out.record("A pushed commit."), "The commits in a push.");

const eventDataFields: Record<EventPreset, Record<string, OutputShape>> = {
  all: {
    issue: out.optional(issueOutput),
    pullRequest: out.optional(pullOutput),
    commits: out.optional(pushedCommitsOutput),
  },
  custom: {
    issue: out.optional(issueOutput),
    pullRequest: out.optional(pullOutput),
    commits: out.optional(pushedCommitsOutput),
  },
  push: { commits: pushedCommitsOutput },
  pull_requests: { pullRequest: pullOutput },
  issues: { issue: issueOutput },
  releases: { release: releaseOutput },
  workflow_runs: { workflowRun: workflowRunOutput },
};

export function eventOutput(preset: EventPreset) {
  return out.object({
    event: out.nullable(
      out.string("The GitHub event name, such as push, issues or pull_request.", "issues"),
    ),
    action: out.nullable(
      out.string(
        "What happened, such as opened or closed. Empty for events without one.",
        "opened",
      ),
    ),
    id: out.nullable(
      out.string(
        "The ID of this delivery. Use it to skip repeats.",
        "72d3162e-cc78-11e3-81ab-4c9367dc0958",
      ),
    ),
    repository: out.nullable(
      out.string("The owner and the name of the repository.", "octocat/hello-world"),
    ),
    sender: out.nullable(out.string("The username of the person who caused the event.", "octocat")),
    data: out.record("The event, in the same form the GitHub actions return.", {
      action: out.optional(out.string("What happened, such as opened or closed.", "opened")),
      repository: out.optional(
        out.record("The repository the event is about.", {
          fullName: out.string("The owner and the name.", "octocat/hello-world"),
        }),
      ),
      sender: out.optional(userOutput("The person who caused the event.")),
      ...eventDataFields[preset],
    }),
    payload: out.record("The full event exactly as GitHub sent it."),
  });
}
