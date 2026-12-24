import { read, write } from "../setup.ts";
import type { SetupDefinition, SetupPermission } from "../setup.ts";

const queryNames: Record<string, string> = {
  Actions: "actions",
  Contents: "contents",
  Issues: "issues",
  Metadata: "metadata",
  "Pull requests": "pull_requests",
  Webhooks: "repository_hooks",
};

const daysUntilExpiry = "90";

function newTokenUrlOf(permissions: SetupPermission[]) {
  const url = new URL("https://github.com/settings/personal-access-tokens/new");
  url.searchParams.set("name", "ChainOS");
  url.searchParams.set("description", "Used by ChainOS workflows");
  url.searchParams.set("expires_in", daysUntilExpiry);
  for (const { name, access } of permissions) {
    const query = queryNames[name];
    if (query) url.searchParams.set(query, access ?? "read");
  }
  return url.toString();
}

export const githubSetup: SetupDefinition = {
  always: read("Metadata"),
  nodes: {
    event: write("Webhooks"),
    get_issue: read("Issues"),
    find_issues: read("Issues"),
    create_issue: write("Issues"),
    update_issue: write("Issues"),
    add_labels: write("Issues"),
    remove_label: write("Issues"),
    add_comment: write("Issues"),
    list_comments: read("Issues"),
    get_pull_request: read("Pull requests"),
    find_pull_requests: read("Pull requests"),
    create_pull_request: write("Pull requests"),
    update_pull_request: write("Pull requests"),
    list_pull_request_files: read("Pull requests"),
    request_reviewers: write("Pull requests"),
    review_pull_request: write("Pull requests"),
    merge_pull_request: write("Contents"),
    get_repository: read("Metadata"),
    list_branches: read("Contents"),
    list_commits: read("Contents"),
    get_file: read("Contents"),
    write_file: write("Contents"),
    list_releases: read("Contents"),
    create_release: write("Contents"),
    run_workflow: write("Actions"),
    list_workflow_runs: read("Actions"),
    get_workflow_run: read("Actions"),
    rerun_workflow_run: write("Actions"),
    cancel_workflow_run: write("Actions"),
  },
  steps: (permissions) => [
    {
      title: "Open a new fine-grained token",
      body: "The link fills in the name, an expiration and the permissions below. Workflows stop when the token expires, so pick an **Expiration** you can keep track of.",
      link: { label: "Create the token on GitHub", url: newTokenUrlOf(permissions) },
    },
    {
      title: "Choose the repositories",
      body: "Under **Resource owner**, pick the account or organization that owns the repositories. Under **Repository access**, choose **Only select repositories** and pick the ones your workflows use. An organization may have to approve the token before it works.",
    },
    {
      title: "Check the permissions",
      body: "Under **Permissions**, make sure these are set. GitHub adds **Metadata** by itself.",
      showsPermissions: true,
    },
    {
      title: "Copy the token",
      body: "Choose **Generate token** and copy it. It starts with `github_pat_` and GitHub shows it only once. Paste it into **Access token**.",
    },
  ],
};
