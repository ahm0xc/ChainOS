import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { repositoryOf } from "./input.ts";
import { signatureOf, webhookSecretOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = { token: "ghp_abc" };

const repo = "https://api.github.com/repos/octocat/hello-world";

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf() {
  const definition = nodeOf("github.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

function rowsOf(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) => ({ number: from + index }));
}

describe("github plugin", () => {
  test("is registered with its host, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "github");
    expect(plugin?.hosts).toEqual(["api.github.com"]);
    expect(installOf("github", "token")).not.toBeNull();
    expect(nodeOf("github.event")?.isTrigger).toBe(true);
    expect(nodeOf("github.merge_pull_request")?.install?.name).toBe("token");
  });

  test("the install test names the account and sends the GitHub headers", async () => {
    const { http, requests } = fakeHttp([{ body: { login: "octocat" } }]);
    const test = installOf("github", "token")?.test;
    expect(await test?.({ values: { token: "Bearer ghp_abc" }, http, net: noNet })).toBe(
      "Connected as octocat.",
    );
    expect(requests[0]).toEqual({
      url: "https://api.github.com/user",
      headers: {
        Authorization: "Bearer ghp_abc",
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Chainos",
      },
      failOnErrorStatus: false,
    });
  });

  test("a repository can be a name or a link", () => {
    expect(repositoryOf("octocat/hello-world")).toBe("octocat/hello-world");
    expect(repositoryOf(" https://github.com/octocat/hello-world.git ")).toBe(
      "octocat/hello-world",
    );
    expect(repositoryOf("github.com/octocat/hello.world/issues/3")).toBe("octocat/hello.world");
    expect(() => repositoryOf("hello-world")).toThrow("is not a repository");
    expect(() => repositoryOf("")).toThrow("Enter a repository");
  });

  test("get issue drops API links and renames fields", async () => {
    const { output, requests } = await runAction(
      "github.get_issue",
      { repository: "octocat/hello-world", number: "#7" },
      [
        {
          body: {
            url: `${repo}/issues/7`,
            html_url: "https://github.com/octocat/hello-world/issues/7",
            node_id: "I_1",
            number: 7,
            state_reason: null,
            user: { login: "octocat", url: "https://api.github.com/users/octocat" },
            labels: [{ name: "bug", url: `${repo}/labels/bug` }],
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe(`${repo}/issues/7`);
    expect(output).toEqual({
      htmlUrl: "https://github.com/octocat/hello-world/issues/7",
      number: 7,
      stateReason: null,
      user: { login: "octocat" },
      labels: [{ name: "bug" }],
    });
  });

  test("find issues leaves pull requests out and reads on until the limit is passed", async () => {
    const first = [...rowsOf(2), { number: 3, pull_request: {} }];
    const { output, requests } = await runAction(
      "github.find_issues",
      { repository: "octocat/hello-world", labels: "bug, help wanted", limit: "2" },
      [{ body: first }, { body: rowsOf(3, 4) }],
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      url: `${repo}/issues`,
      query: {
        state: "open",
        labels: "bug,help wanted",
        sort: "created",
        direction: "desc",
        per_page: "3",
        page: "1",
      },
    });
    expect(requests[1]?.query?.page).toBe("2");
    expect(output).toEqual({ count: 2, hasMore: true, items: rowsOf(2) });
  });

  test("a short page ends the list", async () => {
    const { output, requests } = await runAction(
      "github.list_workflow_runs",
      { repository: "octocat/hello-world", workflow: "ci.yml", status: "failure" },
      [{ body: { total_count: 2, workflow_runs: [{ id: 1 }, { id: 2 }] } }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      url: `${repo}/actions/workflows/ci.yml/runs`,
      query: { status: "failure", per_page: "51", page: "1" },
    });
    expect(output).toEqual({ count: 2, hasMore: false, items: [{ id: 1 }, { id: 2 }] });
  });

  test("create issue sends only the fields that are filled in", async () => {
    const { requests } = await runAction("github.create_issue", {
      repository: "octocat/hello-world",
      title: " Broken link ",
      labels: ["bug", "docs"],
      assignees: "@octocat",
    });
    expect(requests[0]).toMatchObject({ method: "POST", url: `${repo}/issues` });
    expect(requests[0]?.json).toEqual({
      title: "Broken link",
      labels: ["bug", "docs"],
      assignees: ["octocat"],
    });
  });

  test("update issue closes with a reason and needs a change", async () => {
    const { requests } = await runAction("github.update_issue", {
      repository: "octocat/hello-world",
      number: 7,
      state: "not_planned",
    });
    expect(requests[0]).toMatchObject({ method: "PATCH", url: `${repo}/issues/7` });
    expect(requests[0]?.json).toEqual({ state: "closed", state_reason: "not_planned" });
    await expect(
      runAction("github.update_issue", { repository: "octocat/hello-world", number: 7 }),
    ).rejects.toThrow("at least one field");
  });

  test("remove label reports a label the issue did not have", async () => {
    const config = { repository: "octocat/hello-world", number: "7", label: "needs triage" };
    const missing = await runAction("github.remove_label", config, [
      { status: 404 },
      { body: [{ name: "bug" }] },
    ]);
    expect(missing.requests[0]).toMatchObject({
      method: "DELETE",
      url: `${repo}/issues/7/labels/needs%20triage`,
    });
    expect(missing.output).toEqual({ removed: false, count: 0, items: [] });
    const removed = await runAction("github.remove_label", config, [{ body: [{ name: "bug" }] }]);
    expect(removed.output).toEqual({ removed: true, count: 1, items: [{ name: "bug" }] });
  });

  test("remove label does not call a 404 a success when the labels cannot be read", async () => {
    const config = { repository: "octocat/hello-world", number: "7", label: "Bug" };
    await expect(
      runAction("github.remove_label", config, [{ status: 404 }, { status: 404 }]),
    ).rejects.toThrow("could not find that issue or pull request");
    await expect(
      runAction("github.remove_label", config, [{ status: 404 }, { body: [{ name: "bug" }] }]),
    ).rejects.toThrow("did not remove the label Bug");
  });

  test("owners of enterprise managed accounts have an underscore", () => {
    expect(repositoryOf("mona-cat_acme/hello-world")).toBe("mona-cat_acme/hello-world");
  });

  test("an issue number is written in decimal digits", async () => {
    for (const number of ["1e3", "0x10", "1.0", "0", "+4"]) {
      await expect(
        runAction("github.get_issue", { repository: "octocat/hello-world", number }),
      ).rejects.toThrow("is not a number");
    }
  });

  test("merge and review send what GitHub expects", async () => {
    const merge = await runAction("github.merge_pull_request", {
      repository: "octocat/hello-world",
      number: "12",
      method: "squash",
      sha: "abc123",
    });
    expect(merge.requests[0]).toMatchObject({ method: "PUT", url: `${repo}/pulls/12/merge` });
    expect(merge.requests[0]?.json).toEqual({ merge_method: "squash", sha: "abc123" });

    const review = await runAction("github.review_pull_request", {
      repository: "octocat/hello-world",
      number: "12",
      event: "APPROVE",
    });
    expect(review.requests[0]?.json).toEqual({ event: "APPROVE" });
    await expect(
      runAction("github.review_pull_request", {
        repository: "octocat/hello-world",
        number: "12",
        event: "REQUEST_CHANGES",
      }),
    ).rejects.toThrow("Enter a comment");
  });

  test("get file decodes the text and refuses folders and large files", async () => {
    const config = { repository: "octocat/hello-world", path: "/docs/read me.md", branch: "dev" };
    const { output, requests } = await runAction("github.get_file", config, [
      {
        body: {
          type: "file",
          encoding: "base64",
          path: "docs/read me.md",
          name: "read me.md",
          sha: "s1",
          size: 9,
          content: "aMOpbGxv\nIOKckw==\n",
          html_url: "https://github.com/octocat/hello-world/blob/dev/docs/read%20me.md",
        },
      },
    ]);
    expect(requests[0]).toMatchObject({
      url: `${repo}/contents/docs/read%20me.md`,
      query: { ref: "dev" },
    });
    expect(output).toMatchObject({ path: "docs/read me.md", sha: "s1", content: "héllo ✓" });
    await expect(runAction("github.get_file", config, [{ body: [] }])).rejects.toThrow(
      "is a folder",
    );
    await expect(
      runAction("github.get_file", config, [
        { body: { type: "file", encoding: "none", content: "", size: 2_000_000 } },
      ]),
    ).rejects.toThrow("larger than 1 MB");
  });

  test("write file updates with the current sha and creates without one", async () => {
    const config = {
      repository: "octocat/hello-world",
      path: "notes.txt",
      content: "héllo",
      message: "Update notes",
    };
    const updated = await runAction("github.write_file", config, [
      { body: { type: "file", sha: "old" } },
      { body: { content: { path: "notes.txt", sha: "new" }, commit: { sha: "c1" } } },
    ]);
    expect(updated.requests[1]).toMatchObject({ method: "PUT", url: `${repo}/contents/notes.txt` });
    expect(updated.requests[1]?.json).toEqual({
      message: "Update notes",
      content: "aMOpbGxv",
      sha: "old",
    });
    expect(updated.output).toMatchObject({ created: false, sha: "new", commit: { sha: "c1" } });

    const created = await runAction("github.write_file", { ...config, branch: "dev" }, [
      { status: 404 },
      { status: 201, body: { content: { path: "notes.txt", sha: "new" }, commit: {} } },
    ]);
    expect(created.requests[0]?.query).toEqual({ ref: "dev" });
    expect(created.requests[1]?.json).toEqual({
      message: "Update notes",
      content: "aMOpbGxv",
      branch: "dev",
    });
    expect(created.output.created).toBe(true);
  });

  test("run workflow sends the ref and the named inputs", async () => {
    const { output, requests } = await runAction(
      "github.run_workflow",
      {
        repository: "octocat/hello-world",
        workflow: "deploy.yml",
        ref: "main",
        inputs: [
          { key: "environment", value: "production" },
          { key: " ", value: "ignored" },
        ],
      },
      [{ status: 204, body: "" }],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${repo}/actions/workflows/deploy.yml/dispatches`,
      json: { ref: "main", inputs: { environment: "production" } },
    });
    expect(output).toEqual({ started: true, workflow: "deploy.yml", ref: "main" });
  });

  test("failures explain what to check", async () => {
    const config = { repository: "octocat/hello-world", number: "7" };
    await expect(runAction("github.get_issue", config, [{ status: 401 }])).rejects.toThrow(
      "did not accept the access token",
    );
    await expect(runAction("github.get_issue", config, [{ status: 404 }])).rejects.toThrow(
      "could not find that issue. Check that the token can reach this repository and has the Issues permission set to Read.",
    );
    await expect(
      runAction("github.add_comment", { ...config, body: "hi" }, [
        { status: 403, body: { message: "Resource not accessible by personal access token" } },
      ]),
    ).rejects.toThrow("Issues permission set to Read and write");
    await expect(
      runAction("github.get_issue", config, [
        {
          status: 403,
          headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" },
        },
      ]),
    ).rejects.toThrow("rate limiting this token until 2023-11-14T22:13:20.000Z");
    await expect(
      runAction("github.create_issue", { repository: "octocat/hello-world", title: "x" }, [
        {
          status: 422,
          body: {
            message: "Validation Failed",
            errors: [{ resource: "Issue", field: "title", code: "missing_field" }],
          },
        },
      ]),
    ).rejects.toThrow("Validation Failed: title is missing field (status 422)");
  });

  test("a short rate limit wait is retried once", async () => {
    const { output, requests } = await runAction(
      "github.get_issue",
      { repository: "octocat/hello-world", number: "7" },
      [{ status: 429, headers: { "retry-after": "0" } }, { body: { number: 7 } }],
    );
    expect(requests).toHaveLength(2);
    expect(output).toEqual({ number: 7 });
  });
});

describe("github event trigger", () => {
  const body = {
    action: "opened",
    issue: { number: 7, html_url: "https://github.com/octocat/hello-world/issues/7" },
    repository: { full_name: "octocat/hello-world" },
    sender: { login: "octocat" },
  };

  const text = JSON.stringify(body);

  async function parse(
    config: Record<string, JsonValue>,
    headers: Record<string, string>,
    signed = true,
    state: JsonValue = null,
    secret?: string,
  ) {
    const { definition, webhook } = webhookOf();
    const signature = await signatureOf(secret ?? (await webhookSecretOf("ghp_abc")), text);
    return webhook.parse({
      request: {
        method: "POST",
        headers: { ...(signed ? { "x-hub-signature-256": signature } : {}), ...headers },
        query: {},
        body,
        text,
      },
      config: definition.config.parse({ repository: "octocat/hello-world", ...config }),
      installed: install,
      state,
    });
  }

  const issueHeaders = { "x-github-event": "issues", "x-github-delivery": "d1" };

  test("the signature follows the GitHub reference example", async () => {
    expect(await signatureOf("It's a Secret to Everybody", "Hello, World!")).toBe(
      "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    );
  });

  test("accepts a signed event and shapes it", async () => {
    expect(await parse({}, issueHeaders)).toEqual({
      payload: {
        event: "issues",
        action: "opened",
        id: "d1",
        repository: "octocat/hello-world",
        sender: "octocat",
        data: {
          action: "opened",
          issue: { number: 7, htmlUrl: "https://github.com/octocat/hello-world/issues/7" },
          repository: { fullName: "octocat/hello-world" },
          sender: { login: "octocat" },
        },
        payload: body,
      },
    });
  });

  test("rejects a missing or wrong signature", async () => {
    expect(await parse({}, issueHeaders, false)).toMatchObject({ response: { status: 401 } });
    expect(
      await parse({}, { ...issueHeaders, "x-hub-signature-256": `sha256=${"0".repeat(64)}` }),
    ).toMatchObject({ response: { status: 401 } });
  });

  test("answers pings and skips events and actions that are not wanted", async () => {
    expect(await parse({}, { "x-github-event": "ping" })).toEqual({
      response: { status: 200, headers: {}, body: { ok: true } },
    });
    expect(await parse({ events: "push" }, issueHeaders)).toMatchObject({
      response: { status: 200, body: { skipped: true } },
    });
    expect(
      await parse({ events: "issues", actions: "closed, labeled" }, issueHeaders),
    ).toMatchObject({ response: { body: { skipped: true } } });
    expect(await parse({ events: "issues", actions: "Opened" }, issueHeaders)).toMatchObject({
      payload: { action: "opened" },
    });
  });

  test("a webhook with a saved secret refuses the one derived from the token", async () => {
    const state = { repository: "octocat/hello-world", hookId: 1, secret: "saved" };
    expect(await parse({}, issueHeaders, true, state)).toMatchObject({ response: { status: 401 } });
    expect(await parse({}, issueHeaders, true, state, "saved")).toMatchObject({
      payload: { action: "opened" },
    });
  });

  test("enable adds a webhook to the repository and disable removes it", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      { body: [] },
      { status: 201, body: { id: 42 } },
      {},
      { status: 404 },
    ]);
    const context = {
      config: definition.config.parse({
        repository: "https://github.com/octocat/hello-world",
        events: "pull_requests",
      }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual({
      repository: "octocat/hello-world",
      hookId: 42,
      secret: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(requests[0]?.url).toBe(`${repo}/hooks`);
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${repo}/hooks`,
      json: {
        name: "web",
        active: true,
        events: ["pull_request", "pull_request_review", "pull_request_review_comment"],
        config: {
          url: "https://chainos.test/api/hooks/abc",
          content_type: "json",
          secret: (state as { secret: string }).secret,
          insecure_ssl: "0",
        },
      },
    });

    await webhook.disable?.({ ...context, state } as never);
    expect(requests[2]).toMatchObject({ method: "DELETE", url: `${repo}/hooks/42` });
    await webhook.disable?.({ ...context, state } as never);
    await webhook.disable?.({ ...context, state: null } as never);
    expect(requests).toHaveLength(4);
  });

  test("enable replaces a hook left behind at the same address", async () => {
    const { definition, webhook } = webhookOf();
    const webhookUrl = "https://chainos.test/api/hooks/abc";
    const { http, requests } = fakeHttp([
      {
        body: [
          { id: 7, config: { url: webhookUrl } },
          { id: 8, config: { url: "https://elsewhere.test/hook" } },
        ],
      },
      { status: 204 },
      { status: 201, body: { id: 43 } },
    ]);
    await webhook.enable?.({
      config: definition.config.parse({ repository: "octocat/hello-world" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl,
    } as never);
    expect(requests.map((request) => [request.method ?? "GET", request.url])).toEqual([
      ["GET", `${repo}/hooks`],
      ["DELETE", `${repo}/hooks/7`],
      ["POST", `${repo}/hooks`],
    ]);
  });

  test("custom events are checked", async () => {
    const { definition, webhook } = webhookOf();
    const context = (customEvents: string) => ({
      config: definition.config.parse({
        repository: "octocat/hello-world",
        events: "custom",
        customEvents,
      }),
      installed: install,
      http: fakeHttp([{ body: [] }, { body: { id: 1 } }]).http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    });
    await expect(webhook.enable?.(context("") as never)).rejects.toThrow("at least one event");
    await expect(webhook.enable?.(context("Bad Event!") as never)).rejects.toThrow("not an event");
    await expect(webhook.enable?.(context("star\nFORK") as never)).resolves.toEqual({
      repository: "octocat/hello-world",
      hookId: 1,
      secret: expect.any(String),
    });
    expect(definition.validate({ repository: "", events: "all" })).toBe("Enter a repository.");
    expect(definition.validate({ repository: "a/b", events: "custom", customEvents: "" })).toBe(
      "Enter at least one event.",
    );
  });
});
