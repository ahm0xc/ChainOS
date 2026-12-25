import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type {
  HttpFileResponse,
  InstallValues,
  PluginHttpRequest,
  PluginStorage,
} from "../contract.ts";
import { bytesOfText, fileValueOf } from "../files.ts";
import { installOf, nodeOf } from "../registry.ts";
import { headerJsonOf } from "./api.ts";
import { folderPathOf, mimeTypeOfName, pathOf } from "./files.ts";
import { signatureOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput> & { bytes?: Uint8Array };

type Route = (request: PluginHttpRequest, path: string) => Reply | undefined;

const tokenUrl = "https://api.dropboxapi.com/oauth2/token";

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "app-key",
    clientSecret: "app-secret",
    refreshToken: `dropbox-refresh-${counter}`,
    account: "me@example.com",
  };
}

function pathNameOf(request: PluginHttpRequest) {
  return new URL(request.url).pathname.replace(/^\/2/, "");
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  function reply(input: PluginHttpRequest): Reply {
    requests.push(input);
    return input.url === tokenUrl
      ? { body: { access_token: `access-${requests.length}`, expires_in: 14400 } }
      : (route(input, pathNameOf(input)) ?? {});
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const result = reply(input);
        return {
          status: result.status ?? 200,
          headers: result.headers ?? {},
          body: result.body ?? {},
        };
      },
      download: async (input: PluginHttpRequest): Promise<HttpBytesResponse> => {
        const result = reply(input);
        const status = result.status ?? 200;
        return {
          status,
          headers: result.headers ?? {},
          body: result.body ?? "",
          bytes: status < 400 ? (result.bytes ?? new Uint8Array()) : null,
        };
      },
      downloadFile: async (
        input: PluginHttpRequest,
        described: { name: string; mimeType?: string },
      ): Promise<HttpFileResponse> => {
        const result = reply(input);
        const status = result.status ?? 200;
        return {
          status,
          headers: result.headers ?? {},
          body: result.body ?? "",
          file:
            status < 400
              ? fileValueOf({
                  name: described.name,
                  mimeType: described.mimeType ?? "application/octet-stream",
                  bytes: result.bytes ?? new Uint8Array(),
                })
              : null,
        };
      },
    },
  };
}

function memoryStorage() {
  const store = new Map<string, JsonValue>();
  const storage: PluginStorage = {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
    },
    delete: async (key) => {
      store.delete(key);
    },
    increment: async (key, by) => {
      const next = Number(store.get(key) ?? 0) + by;
      store.set(key, next);
      return next;
    },
  };
  return { store, storage };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  extra: {
    limits?: EngineLimits;
    storage?: PluginStorage;
    installed?: InstallValues;
    nodeId?: string;
    workflowId?: string;
  } = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const limits = extra.limits ?? defaultLimits;
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: extra.installed ?? installedValues(),
    http,
    limits,
    files: createPluginFiles({ limits }),
    storage: extra.storage ?? memoryStorage().storage,
    node: { id: extra.nodeId ?? "node_1" },
    workflowId: extra.workflowId,
  } as never);
  return {
    output: result.output,
    requests: requests.filter((item) => item.url !== tokenUrl),
  };
}

function argsOf(request: PluginHttpRequest): JsonValue {
  const header = request.headers?.["Dropbox-API-Arg"];
  return JSON.parse(header ?? request.body ?? "null") as JsonValue;
}

const fileReply = {
  ".tag": "file",
  id: "id:f1",
  name: "Report.csv",
  path_display: "/Reports/Report.csv",
  path_lower: "/reports/report.csv",
  size: 12,
  rev: "rev1",
  content_hash: "hash1",
  client_modified: "2026-01-15T09:30:00Z",
  server_modified: "2026-01-15T09:30:05Z",
};

const folderReply = {
  ".tag": "folder",
  id: "id:d1",
  name: "Reports",
  path_display: "/Reports",
  path_lower: "/reports",
};

const deletedReply = {
  ".tag": "deleted",
  name: "old.txt",
  path_display: "/Reports/old.txt",
  path_lower: "/reports/old.txt",
};

describe("dropbox helpers", () => {
  test("paths are tidied and ids are kept", () => {
    expect(pathOf("Reports/2026/", "a path")).toBe("/Reports/2026");
    expect(pathOf("//Reports//a.pdf", "a path")).toBe("/Reports/a.pdf");
    expect(pathOf("id:abc_123-XY", "a path")).toBe("id:abc_123-XY");
    expect(pathOf("https://www.dropbox.com/home/My%20Files/a.pdf", "a path")).toBe(
      "/My Files/a.pdf",
    );
    expect(() => pathOf("", "a file path")).toThrow("Enter a file path.");
    expect(() => pathOf("https://www.dropbox.com/scl/fi/abc/a.pdf?dl=0", "a path")).toThrow(
      "shared link cannot be used as a path",
    );
    expect(folderPathOf("", "a folder")).toBe("");
    expect(folderPathOf("/", "a folder")).toBe("");
  });

  test("the argument header only holds ASCII", () => {
    expect(headerJsonOf({ path: "/Büro/日本.txt" })).toBe(
      '{"path":"/B\\u00fcro/\\u65e5\\u672c.txt"}',
    );
  });

  test("media types come from the file name", () => {
    expect(mimeTypeOfName("Report.CSV")).toBe("text/csv");
    expect(mimeTypeOfName("archive.unknown")).toBe("application/octet-stream");
  });
});

describe("dropbox plugin", () => {
  test("is registered with a Dropbox OAuth install", () => {
    const install = installOf("dropbox", "account");
    expect(install?.oauth?.provider).toBe("Dropbox");
    expect(install?.oauth?.tokenUrl).toBe(tokenUrl);
    expect(install?.oauth?.authorizeParams).toEqual({ token_access_type: "offline" });
    expect(install?.oauth?.requiredScopes).toContain("account_info.read");
    expect(nodeOf("dropbox.upload_file")?.plugin.hosts).toEqual([
      "api.dropboxapi.com",
      "content.dropboxapi.com",
    ]);
  });

  test("list folder follows the cursor until the limit", async () => {
    const { output, requests } = await runAction(
      "dropbox.list_folder",
      { folder: "/Reports", maxResults: "2" },
      (_request, path): Reply =>
        path === "/files/list_folder"
          ? { body: { entries: [folderReply], cursor: "c1", has_more: true } }
          : { body: { entries: [fileReply, deletedReply], cursor: "c2", has_more: false } },
    );
    expect(requests.map(pathNameOf)).toEqual(["/files/list_folder", "/files/list_folder/continue"]);
    expect(requests[0]?.url).toBe("https://api.dropboxapi.com/2/files/list_folder");
    expect(requests[0]?.headers?.Authorization).toStartWith("Bearer access-");
    expect(argsOf(requests[0]!)).toMatchObject({ path: "/Reports", recursive: false, limit: 2 });
    expect(argsOf(requests[1]!)).toEqual({ cursor: "c1" });
    expect(output).toMatchObject({ count: 2, hasMore: true });
    expect((output as { files: JsonValue[] }).files[1]).toMatchObject({
      id: "id:f1",
      type: "file",
      path: "/Reports/Report.csv",
      parentPath: "/Reports",
      size: 12,
      isDownloadable: true,
    });
  });

  test("search sends the filters and unwraps the matches", async () => {
    const { output, requests } = await runAction(
      "dropbox.search_files",
      { query: "report", folder: "Reports", searchIn: "names", extensions: ".PDF, csv" },
      () => ({
        body: {
          matches: [{ metadata: { ".tag": "metadata", metadata: fileReply } }],
          has_more: true,
        },
      }),
    );
    expect(argsOf(requests[0]!)).toEqual({
      query: "report",
      options: {
        max_results: 10,
        file_status: "active",
        filename_only: true,
        path: "/Reports",
        file_extensions: ["pdf", "csv"],
      },
    });
    expect(output).toMatchObject({ count: 1, hasMore: true, files: [{ name: "Report.csv" }] });
  });

  test("download fetches from the content host with the path in a header", async () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const { output, requests } = await runAction(
      "dropbox.download_file",
      { path: "/Fotos/Büro.png" },
      (_request, path): Reply =>
        path === "/files/download"
          ? { bytes }
          : { body: { ...fileReply, name: "Büro.png", path_display: "/Fotos/Büro.png", size: 4 } },
    );
    expect(requests[1]?.url).toBe("https://content.dropboxapi.com/2/files/download");
    expect(requests[1]?.headers?.["Dropbox-API-Arg"]).toBe('{"path":"/Fotos/B\\u00fcro.png"}');
    expect(requests[1]?.body).toBeUndefined();
    const result = output as { file: { name: string; base64: string }; mimeType: string };
    expect(result.mimeType).toBe("image/png");
    expect(result.file).toMatchObject({ name: "Büro.png", mimeType: "image/png", size: 4 });
    expect(Buffer.from(result.file.base64, "base64")).toEqual(Buffer.from(bytes));
  });

  test("download returns text, and refuses binary files and folders", async () => {
    const { output } = await runAction(
      "dropbox.download_file",
      { path: "id:f1", returnAs: "text" },
      (_request, path): Reply =>
        path === "/files/download" ? { bytes: bytesOfText("a,b\n1,2\n") } : { body: fileReply },
    );
    expect(output).toMatchObject({ name: "Report.csv", mimeType: "text/csv", text: "a,b\n1,2\n" });
    await expect(
      runAction("dropbox.download_file", { path: "/a.pdf", returnAs: "text" }, () => ({
        body: { ...fileReply, name: "a.pdf" },
      })),
    ).rejects.toThrow("not a text file");
    await expect(
      runAction("dropbox.download_file", { path: "/Reports" }, () => ({ body: folderReply })),
    ).rejects.toThrow("That is a folder");
  });

  test("download exports a file Dropbox cannot download as it is", async () => {
    const { output, requests } = await runAction(
      "dropbox.download_file",
      { path: "/Notes.paper", returnAs: "text", exportAs: "markdown" },
      (_request, path): Reply =>
        path === "/files/export"
          ? {
              bytes: bytesOfText("# Notes"),
              headers: {
                "dropbox-api-result": JSON.stringify({ export_metadata: { name: "Notes.md" } }),
              },
            }
          : { body: { ...fileReply, name: "Notes.paper", is_downloadable: false } },
    );
    expect(argsOf(requests[1]!)).toEqual({ path: "/Notes.paper", export_format: "markdown" });
    expect(output).toMatchObject({ name: "Notes.md", mimeType: "text/markdown", text: "# Notes" });
  });

  test("upload sends text in one request and maps the conflict choice", async () => {
    const { output, requests } = await runAction(
      "dropbox.upload_file",
      { folder: "Reports", name: "new.csv", content: "a,b\n", conflict: "overwrite" },
      () => ({ body: fileReply }),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://content.dropboxapi.com/2/files/upload");
    expect(requests[0]?.headers?.["Content-Type"]).toBe("application/octet-stream");
    expect(argsOf(requests[0]!)).toEqual({
      path: "/Reports/new.csv",
      mode: "overwrite",
      autorename: false,
    });
    expect(Buffer.from(requests[0]!.bodyBytes!).toString()).toBe("a,b\n");
    expect(output).toMatchObject({ id: "id:f1", path: "/Reports/Report.csv" });
  });

  test("upload takes the name of a file value and renames by default", async () => {
    const file = fileValueOf({ name: "photo.png", mimeType: "image/png", bytes: bytesOfText("x") });
    const { requests } = await runAction("dropbox.upload_file", { content: file }, () => ({
      body: fileReply,
    }));
    expect(argsOf(requests[0]!)).toEqual({ path: "/photo.png", mode: "add", autorename: true });
  });

  test("upload sends a large file in parts through an upload session", async () => {
    const limits = { ...defaultLimits, maxHttpRequestBytes: 4096 + 10 };
    const file = fileValueOf({
      name: "big.bin",
      mimeType: "application/octet-stream",
      bytes: new Uint8Array(64).fill(7),
    });
    const { requests } = await runAction(
      "dropbox.upload_file",
      { folder: "/Big", content: file },
      (_request, path): Reply =>
        path === "/files/upload_session/start"
          ? { body: { session_id: "s1" } }
          : { body: fileReply },
      { limits },
    );
    expect(requests.map(pathNameOf)).toEqual([
      "/files/upload_session/start",
      "/files/upload_session/finish",
    ]);
    expect(requests[0]?.bodyBytes?.byteLength).toBe(64);
    expect(argsOf(requests[1]!)).toEqual({
      cursor: { session_id: "s1", offset: 64 },
      commit: { path: "/Big/big.bin", mode: "add", autorename: true },
    });
  });

  test("create folder returns the folder that is already there", async () => {
    const { output, requests } = await runAction(
      "dropbox.create_folder",
      { path: "Reports" },
      (_request, path): Reply =>
        path === "/files/create_folder_v2"
          ? { status: 409, body: { error_summary: "path/conflict/folder/.." } }
          : { body: folderReply },
    );
    expect(requests.map(pathNameOf)).toEqual(["/files/create_folder_v2", "/files/get_metadata"]);
    expect(output).toMatchObject({ id: "id:d1", isFolder: true, parentPath: "/" });
    await expect(
      runAction("dropbox.create_folder", { path: "Reports" }, () => ({
        status: 409,
        body: { error_summary: "path/conflict/file/." },
      })),
    ).rejects.toThrow("already there");
  });

  test("move works out the destination from the current path", async () => {
    const renamed = await runAction(
      "dropbox.move_file",
      { path: "id:f1", name: "Final.csv", conflict: "fail" },
      (_request, path): Reply =>
        path === "/files/get_metadata" ? { body: fileReply } : { body: { metadata: fileReply } },
    );
    expect(argsOf(renamed.requests[1]!)).toEqual({
      from_path: "id:f1",
      to_path: "/Reports/Final.csv",
      autorename: false,
    });
    const moved = await runAction(
      "dropbox.move_file",
      { path: "/Reports/Report.csv", folder: "/" },
      (_request, path): Reply =>
        path === "/files/get_metadata" ? { body: fileReply } : { body: { metadata: fileReply } },
    );
    expect(argsOf(moved.requests[1]!)).toMatchObject({ to_path: "/Report.csv", autorename: true });
    const direct = await runAction(
      "dropbox.copy_file",
      { path: "/a.txt", folder: "Archive", name: "b.txt" },
      () => ({ body: { metadata: fileReply } }),
    );
    expect(direct.requests.map(pathNameOf)).toEqual(["/files/copy_v2"]);
    expect(argsOf(direct.requests[0]!)).toMatchObject({ to_path: "/Archive/b.txt" });
    await expect(runAction("dropbox.move_file", { path: "/a.txt" }, () => ({}))).rejects.toThrow(
      "destination folder, a new name, or both",
    );
  });

  test("share refuses an existing link that is not what was asked for", async () => {
    const link = {
      url: "https://www.dropbox.com/scl/fi/abc/Report.csv?rlkey=k1&dl=0",
      link_permissions: { resolved_visibility: { ".tag": "public" } },
    };
    const reply = (_request: unknown, path: string): Reply =>
      path === "/sharing/create_shared_link_with_settings"
        ? { status: 409, body: { error_summary: "shared_link_already_exists/metadata/." } }
        : { body: { links: [link], has_more: false } };
    const asked: Record<string, JsonValue>[] = [{ audience: "team" }, { expires: "2026-12-31" }];
    for (const config of asked) {
      await expect(
        runAction("dropbox.share_file", { path: "/a.txt", ...config }, reply),
      ).rejects.toThrow("different audience or expiry");
    }
  });

  test("a broken % escape does not surface as a URIError", async () => {
    await expect(
      runAction("dropbox.get_file", { path: "https://www.dropbox.com/home/a%zz" }, () => ({})),
    ).rejects.toThrow("broken % escape");
    const saved = await runAction(
      "dropbox.save_url",
      { url: "https://example.com/a%zz.pdf" },
      () => ({ body: { ".tag": "complete", name: "a%zz.pdf" } }),
    );
    expect(argsOf(saved.requests[0]!)).toMatchObject({ path: "/a%zz.pdf" });
  });

  test("share returns the existing link when the file already has one", async () => {
    const link = {
      ".tag": "file",
      url: "https://www.dropbox.com/scl/fi/abc/Report.csv?rlkey=k1&dl=0",
      id: "id:f1",
      name: "Report.csv",
      path_lower: "/reports/report.csv",
      link_permissions: { resolved_visibility: { ".tag": "public" } },
      expires: "2026-12-31T00:00:00Z",
    };
    const { output, requests } = await runAction(
      "dropbox.share_file",
      { path: "/Reports/Report.csv", expires: "2026-12-31" },
      (_request, path): Reply =>
        path === "/sharing/create_shared_link_with_settings"
          ? { status: 409, body: { error_summary: "shared_link_already_exists/metadata/." } }
          : { body: { links: [link], has_more: false } },
    );
    expect(argsOf(requests[0]!)).toEqual({
      path: "/Reports/Report.csv",
      settings: { audience: "public", access: "viewer", expires: "2026-12-31T00:00:00Z" },
    });
    expect(output).toEqual({
      url: link.url,
      directUrl: "https://www.dropbox.com/scl/fi/abc/Report.csv?rlkey=k1&dl=1",
      id: "id:f1",
      name: "Report.csv",
      path: "/reports/report.csv",
      isFolder: false,
      visibility: "public",
      expires: "2026-12-31T00:00:00Z",
      created: false,
    });
  });

  test("share removes a link by its URL", async () => {
    const { output, requests } = await runAction(
      "dropbox.share_file",
      { action: "remove", url: "https://www.dropbox.com/scl/fi/abc/a.pdf?dl=0" },
      () => ({ body: null }),
    );
    expect(pathNameOf(requests[0]!)).toBe("/sharing/revoke_shared_link");
    expect(output).toEqual({
      removed: true,
      url: "https://www.dropbox.com/scl/fi/abc/a.pdf?dl=0",
    });
  });

  test("save URL names the file after the URL and reports an unfinished job", async () => {
    const done = await runAction(
      "dropbox.save_url",
      { url: "https://example.com/files/My%20Report.pdf?x=1", folder: "Inbox" },
      () => ({ body: { ...fileReply, ".tag": "complete" } }),
    );
    expect(argsOf(done.requests[0]!)).toEqual({
      path: "/Inbox/My Report.pdf",
      url: "https://example.com/files/My%20Report.pdf?x=1",
    });
    expect(done.output).toMatchObject({ completed: true, jobId: null, file: { id: "id:f1" } });
    const pending = await runAction(
      "dropbox.save_url",
      { url: "https://example.com/a.zip", wait: "0" },
      () => ({ body: { ".tag": "async_job_id", async_job_id: "job1" } }),
    );
    expect(pending.requests).toHaveLength(1);
    expect(pending.output).toEqual({ completed: false, jobId: "job1", file: null });
    await expect(
      runAction("dropbox.save_url", { url: "ftp://example.com/a.zip" }, () => ({})),
    ).rejects.toThrow("not a valid URL");
  });

  test("get account works out how full the storage is", async () => {
    const { output } = await runAction("dropbox.get_account", {}, (_request, path): Reply =>
      path === "/users/get_space_usage"
        ? { body: { used: 500, allocation: { ".tag": "individual", allocated: 2000 } } }
        : {
            body: {
              account_id: "dbid:1",
              name: { display_name: "Ada" },
              email: "ada@example.com",
              country: "GB",
              account_type: { ".tag": "pro" },
            },
          },
    );
    expect(output).toEqual({
      accountId: "dbid:1",
      name: "Ada",
      email: "ada@example.com",
      country: "GB",
      accountType: "pro",
      usedBytes: 500,
      allocatedBytes: 2000,
      usedPercent: 25,
    });
  });

  test("a missing permission names the scope to turn on", async () => {
    await expect(
      runAction("dropbox.delete_file", { path: "/a.txt" }, () => ({
        status: 401,
        body: {
          error_summary: "missing_scope/.",
          error: { ".tag": "missing_scope", required_scope: "files.content.write" },
        },
      })),
    ).rejects.toThrow("Turn on files.content.write on the Permissions tab");
  });

  test("an expired token is refreshed once, and a rate limit is retried", async () => {
    let calls = 0;
    const expired = await runAction("dropbox.get_file", { path: "/a.txt" }, () => {
      calls++;
      return calls === 1
        ? { status: 401, body: { error: { ".tag": "expired_access_token" } } }
        : { body: fileReply };
    });
    expect(expired.requests).toHaveLength(2);
    expect(expired.requests[0]?.headers?.Authorization).not.toBe(
      expired.requests[1]?.headers?.Authorization,
    );
    calls = 0;
    const limited = await runAction("dropbox.get_file", { path: "/a.txt" }, () => {
      calls++;
      return calls === 1
        ? { status: 429, headers: { "retry-after": "0.01" }, body: {} }
        : { body: fileReply };
    });
    expect(limited.output).toMatchObject({ id: "id:f1" });
    await expect(
      runAction("dropbox.get_file", { path: "/missing.txt" }, () => ({
        status: 409,
        body: { error_summary: "path/not_found/.." },
      })),
    ).rejects.toThrow("could not find that file or folder");
  });
});

describe("dropbox list changes", () => {
  const installed = installedValues();

  test("the first run starts watching and later runs return each change once", async () => {
    const { storage, store } = memoryStorage();
    const extra = { storage, installed };
    const first = await runAction(
      "dropbox.list_changes",
      { folder: "/Reports" },
      () => ({ body: { cursor: "c1" } }),
      extra,
    );
    expect(first.requests.map(pathNameOf)).toEqual(["/files/list_folder/get_latest_cursor"]);
    expect(argsOf(first.requests[0]!)).toMatchObject({ path: "/Reports", recursive: true });
    expect(first.output).toEqual({ changes: [], count: 0, hasMore: false, started: true });

    const second = await runAction(
      "dropbox.list_changes",
      { folder: "/Reports" },
      () => ({
        body: { entries: [fileReply, folderReply, deletedReply], cursor: "c2", has_more: false },
      }),
      extra,
    );
    expect(argsOf(second.requests[0]!)).toEqual({ cursor: "c1" });
    expect(second.output).toMatchObject({ count: 1, hasMore: false, started: false });
    expect((second.output as { changes: JsonValue[] }).changes[0]).toMatchObject({ id: "id:f1" });
    expect(store.get("changes:node_1")).toMatchObject({ cursor: "c2" });

    const everything = await runAction(
      "dropbox.list_changes",
      { folder: "/Reports", include: "all" },
      () => ({ body: { entries: [deletedReply], cursor: "c3", has_more: false } }),
      extra,
    );
    expect(everything.output).toMatchObject({ count: 1, changes: [{ type: "deleted", id: null }] });
  });

  test("the first run can return what is already in the folder", async () => {
    const { storage, store } = memoryStorage();
    const { output, requests } = await runAction(
      "dropbox.list_changes",
      { startFrom: "existing", maxResults: "1" },
      () => ({ body: { entries: [fileReply], cursor: "c1", has_more: true } }),
      { storage, installed },
    );
    expect(requests.map(pathNameOf)).toEqual(["/files/list_folder"]);
    expect(argsOf(requests[0]!)).toMatchObject({ path: "", limit: 1 });
    expect(output).toMatchObject({ count: 1, hasMore: true, started: true });
    expect(store.get("changes:node_1")).toMatchObject({ cursor: "c1" });
  });

  test("another folder or another node starts again", async () => {
    const { storage, store } = memoryStorage();
    const extra = { storage, installed };
    const reply = () => ({ body: { cursor: "c1" } });
    await runAction("dropbox.list_changes", { folder: "/A" }, reply, extra);
    const moved = await runAction("dropbox.list_changes", { folder: "/B" }, reply, extra);
    expect(moved.output).toMatchObject({ started: true });
    await runAction("dropbox.list_changes", { folder: "/B" }, reply, { ...extra, nodeId: "n2" });
    expect([...store.keys()]).toEqual(["changes:node_1", "changes:n2"]);
  });

  test("each workflow keeps its own position, and an older position is taken over once", async () => {
    const { storage, store } = memoryStorage();
    const watching = JSON.stringify([installed.account, "", true]);
    store.set("changes:node_1", { cursor: "old", watching });
    const reply = () => ({ body: { entries: [], cursor: "next", has_more: false } });

    const first = await runAction("dropbox.list_changes", {}, reply, {
      storage,
      installed,
      workflowId: "w1",
    });
    expect(argsOf(first.requests[0]!)).toEqual({ cursor: "old" });
    expect([...store.keys()]).toEqual(["changes:w1:node_1"]);

    const copy = await runAction("dropbox.list_changes", {}, () => ({ body: { cursor: "now" } }), {
      storage,
      installed,
      workflowId: "w2",
    });
    expect(copy.output).toMatchObject({ started: true });
    expect(store.get("changes:w2:node_1")).toMatchObject({ cursor: "now" });
  });

  test("a cursor Dropbox dropped starts watching again", async () => {
    const { storage, store } = memoryStorage();
    store.set("changes:node_1", {
      cursor: "old",
      watching: JSON.stringify([installed.account, "", true]),
    });
    const { output, requests } = await runAction(
      "dropbox.list_changes",
      {},
      (_request, path): Reply =>
        path === "/files/list_folder/continue"
          ? { status: 409, body: { error_summary: "reset/.." } }
          : { body: { cursor: "fresh" } },
      { storage, installed },
    );
    expect(requests.map(pathNameOf)).toEqual([
      "/files/list_folder/continue",
      "/files/list_folder/get_latest_cursor",
    ]);
    expect(output).toMatchObject({ count: 0, started: true });
    expect(store.get("changes:node_1")).toMatchObject({ cursor: "fresh" });
  });

  test("a run that lost the race returns nothing", async () => {
    const { storage, store } = memoryStorage();
    const watching = JSON.stringify([installed.account, "", true]);
    store.set("changes:node_1", { cursor: "c1", watching });
    const { output } = await runAction(
      "dropbox.list_changes",
      {},
      () => {
        store.set("changes:node_1", { cursor: "c2", watching });
        return { body: { entries: [fileReply], cursor: "c2", has_more: false } };
      },
      { storage, installed },
    );
    expect(output).toEqual({ changes: [], count: 0, hasMore: false, started: false });
    expect(store.get("changes:node_1")).toMatchObject({ cursor: "c2" });
  });
});

describe("dropbox files changed trigger", () => {
  const definition = nodeOf("dropbox.files_changed");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  const installed = { clientSecret: "app-secret" };
  const body = { list_folder: { accounts: ["dbid:1"] }, delta: { users: [1] } };
  const text = JSON.stringify(body);

  test("accepts GET for the check and POST for notifications", () => {
    expect(webhook.method?.(definition.config.parse({}))).toBe("ANY");
  });

  test("answers the Dropbox check by sending the challenge back as text", async () => {
    const result = await webhook.parse({
      request: { method: "GET", headers: {}, query: { challenge: "abc123" }, body: null, text: "" },
      config: definition.config.parse({}),
      installed,
    });
    expect(result).toEqual({
      response: {
        status: 200,
        headers: { "Content-Type": "text/plain", "X-Content-Type-Options": "nosniff" },
        body: "abc123",
      },
    });
  });

  test("starts a run for a signed notification", async () => {
    const result = await webhook.parse({
      request: {
        method: "POST",
        headers: { "x-dropbox-signature": await signatureOf("app-secret", text) },
        query: {},
        body,
        text,
      },
      config: definition.config.parse({}),
      installed,
    });
    expect(result).toEqual({ payload: { accounts: ["dbid:1"], count: 1, payload: body } });
  });

  test("refuses a forged or unsigned notification", async () => {
    const forged = await webhook.parse({
      request: {
        method: "POST",
        headers: { "x-dropbox-signature": await signatureOf("other-secret", text) },
        query: {},
        body,
        text,
      },
      config: definition.config.parse({}),
      installed,
    });
    expect(forged).toMatchObject({ response: { status: 401 } });
    const unsigned = await webhook.parse({
      request: { method: "POST", headers: {}, query: {}, body, text },
      config: definition.config.parse({}),
      installed,
    });
    expect(unsigned).toMatchObject({ response: { status: 401 } });
  });
});
