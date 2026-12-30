import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { bytesOfText, fileValueOf, isFileValue, isTextMimeType, textOfBytes } from "../files.ts";
import { installOf, nodeOf } from "../registry.ts";

type Reply = Partial<HttpResponseOutput> & { bytes?: Uint8Array };

type Route = (request: PluginHttpRequest) => Reply | undefined;

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `drive-refresh-${counter}`,
    account: "me@example.com",
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  function reply(input: PluginHttpRequest): Reply {
    requests.push(input);
    return input.url === "https://oauth2.googleapis.com/token"
      ? { body: { access_token: "access-token", expires_in: 3600 } }
      : (route(input) ?? {});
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
          headers: {},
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
          headers: {},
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

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  limits: EngineLimits = defaultLimits,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: installedValues(),
    http,
    limits,
    files: createPluginFiles({ limits }),
  } as never);
  return {
    output: result.output,
    requests: requests.filter((item) => !item.url.includes("oauth2")),
  };
}

function urlOf(request: PluginHttpRequest) {
  return new URL(request.url);
}

function isMedia(request: PluginHttpRequest) {
  return urlOf(request).searchParams.get("alt") === "media";
}

const fileReply = {
  id: "f1",
  name: "report.csv",
  mimeType: "text/csv",
  size: "12",
  owners: [{ emailAddress: "me@example.com" }],
};

describe("files helper", () => {
  test("round trips bytes through a file value", () => {
    const file = fileValueOf({
      name: "a.bin",
      mimeType: "application/octet-stream",
      bytes: new Uint8Array([0, 255, 10]),
    });
    expect(isFileValue(file)).toBe(true);
    expect(file.size).toBe(3);
    expect(isFileValue({ name: "a" })).toBe(false);
    expect(isTextMimeType("text/csv; charset=utf-8")).toBe(true);
    expect(isTextMimeType("application/pdf")).toBe(false);
    expect(textOfBytes(bytesOfText("héllo"))).toBe("héllo");
  });
});

describe("drive plugin", () => {
  test("search combines the query, folder and trash filter", async () => {
    const { output, requests } = await runAction(
      "drive.search_files",
      { query: "name contains 'invoice'", folderId: "folder_1", maxResults: "5" },
      () => ({ body: { files: [fileReply], nextPageToken: "next" } }),
    );
    const query = urlOf(requests[0]!).searchParams;
    expect(query.get("q")).toBe(
      "(name contains 'invoice') and 'folder_1' in parents and trashed = false",
    );
    expect(query.get("pageSize")).toBe("5");
    expect(query.get("supportsAllDrives")).toBe("true");
    expect(output).toMatchObject({ count: 1, hasMore: true });
    expect((output as { files: { size: number; owners: string[] }[] }).files[0]).toMatchObject({
      id: "f1",
      size: 12,
      owners: ["me@example.com"],
    });
  });

  test("search rejects a bad result count", async () => {
    await expect(
      runAction("drive.search_files", { maxResults: "500" }, () => ({})),
    ).rejects.toThrow("whole number from 1 to 100");
  });

  test("get file accepts a Drive link in place of an ID", async () => {
    const { requests } = await runAction(
      "drive.get_file",
      { fileId: "https://drive.google.com/file/d/abc_123-XY/view?usp=sharing" },
      () => ({ body: fileReply }),
    );
    expect(urlOf(requests[0]!).pathname).toBe("/drive/v3/files/abc_123-XY");
    await expect(runAction("drive.get_file", { fileId: "not an id!" }, () => ({}))).rejects.toThrow(
      "not a Google Drive ID",
    );
  });

  test("download returns a regular file as a file value", async () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const { output, requests } = await runAction(
      "drive.download_file",
      { fileId: "f1" },
      (request) =>
        isMedia(request)
          ? { bytes }
          : { body: { id: "f1", name: "photo.png", mimeType: "image/png", size: "4" } },
    );
    expect(urlOf(requests[1]!).searchParams.get("alt")).toBe("media");
    const result = output as { file: { name: string; base64: string; size: number }; size: number };
    expect(result.file).toMatchObject({ name: "photo.png", mimeType: "image/png", size: 4 });
    expect(Buffer.from(result.file.base64, "base64")).toEqual(Buffer.from(bytes));
  });

  test("download exports a Google Doc as text by default", async () => {
    const { output, requests } = await runAction(
      "drive.download_file",
      { fileId: "doc1", returnAs: "text" },
      (request) =>
        urlOf(request).pathname.endsWith("/export")
          ? { bytes: bytesOfText("Hello Drive") }
          : {
              body: { id: "doc1", name: "Plan", mimeType: "application/vnd.google-apps.document" },
            },
    );
    expect(urlOf(requests[1]!).searchParams.get("mimeType")).toBe("text/plain");
    expect(output).toMatchObject({ name: "Plan.txt", mimeType: "text/plain", text: "Hello Drive" });
  });

  test("download explains what it cannot do", async () => {
    const folder = () => ({
      body: { id: "x", name: "Stuff", mimeType: "application/vnd.google-apps.folder" },
    });
    await expect(runAction("drive.download_file", { fileId: "x" }, folder)).rejects.toThrow(
      "is a folder",
    );
    const sheet = () => ({
      body: { id: "x", name: "S", mimeType: "application/vnd.google-apps.spreadsheet" },
    });
    await expect(
      runAction("drive.download_file", { fileId: "x", exportAs: "docx" }, sheet),
    ).rejects.toThrow("can be exported as csv, pdf, xlsx");
    const big = () => ({
      body: { id: "x", name: "Big", mimeType: "video/mp4", size: String(50 * 1024 * 1024) },
    });
    await expect(runAction("drive.download_file", { fileId: "x" }, big)).rejects.toThrow(
      "at most 5 MB",
    );
    const binary = (request: PluginHttpRequest) =>
      isMedia(request)
        ? { bytes: new Uint8Array([1]) }
        : { body: { id: "x", name: "a.pdf", mimeType: "application/pdf", size: "1" } };
    await expect(
      runAction("drive.download_file", { fileId: "x", returnAs: "text" }, binary),
    ).rejects.toThrow("not a text file");
  });

  test("create file uploads multipart metadata and content", async () => {
    const { output, requests } = await runAction(
      "drive.create_file",
      { name: "notes.txt", content: "héllo", folderId: "folder_1" },
      () => ({ body: fileReply }),
    );
    const request = requests[0]!;
    expect(request.url).toStartWith("https://www.googleapis.com/upload/drive/v3/files?");
    expect(urlOf(request).searchParams.get("uploadType")).toBe("multipart");
    expect(request.headers?.["Content-Type"]).toStartWith("multipart/related; boundary=");
    const sent = textOfBytes(request.bodyBytes!);
    expect(sent).toContain('"name":"notes.txt"');
    expect(sent).toContain('"parents":["folder_1"]');
    expect(sent).toContain("Content-Type: text/plain");
    expect(sent).toContain("héllo");
    expect(output).toMatchObject({ id: "f1" });
  });

  test("create file takes the name and type from a file value and can convert it", async () => {
    const file = fileValueOf({
      name: "data.csv",
      mimeType: "text/csv",
      bytes: bytesOfText("a,b\n1,2"),
    });
    const { requests } = await runAction(
      "drive.create_file",
      { content: file, convert: "spreadsheet" },
      () => ({ body: fileReply }),
    );
    const sent = textOfBytes(requests[0]!.bodyBytes!);
    expect(sent).toContain('"name":"data.csv"');
    expect(sent).toContain('"mimeType":"application/vnd.google-apps.spreadsheet"');
    expect(sent).toContain("Content-Type: text/csv");
    expect(sent).toContain("a,b\n1,2");
  });

  test("create file uploads a large file in chunks", async () => {
    const megabyte = 1024 * 1024;
    const bytes = Uint8Array.from({ length: 9 * megabyte }, (_, index) => index % 251);
    const file = fileValueOf({ name: "clip.mp4", mimeType: "video/mp4", bytes });
    const session = "https://www.googleapis.com/upload/drive/v3/files?upload_id=abc";
    const { requests, output } = await runAction(
      "drive.create_file",
      { content: file, folderId: "folder_1" },
      (request) => {
        if (request.method === "POST") return { headers: { location: session } };
        return request.headers?.["Content-Range"]?.startsWith(`bytes ${8 * megabyte}-`)
          ? { body: fileReply }
          : { status: 308 };
      },
      { ...defaultLimits, maxFileBytes: 20 * megabyte },
    );
    const [start, ...chunks] = requests;
    expect(urlOf(start!).searchParams.get("uploadType")).toBe("resumable");
    expect(start!.json).toEqual({ name: "clip.mp4", parents: ["folder_1"] });
    expect(start!.headers).toMatchObject({
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(9 * megabyte),
    });
    expect(chunks.map((chunk) => chunk.url)).toEqual([session, session, session]);
    expect(chunks.map((chunk) => chunk.headers?.["Content-Range"])).toEqual([
      `bytes 0-${4 * megabyte - 1}/${9 * megabyte}`,
      `bytes ${4 * megabyte}-${8 * megabyte - 1}/${9 * megabyte}`,
      `bytes ${8 * megabyte}-${9 * megabyte - 1}/${9 * megabyte}`,
    ]);
    expect(Buffer.concat(chunks.map((chunk) => chunk.bodyBytes!))).toEqual(Buffer.from(bytes));
    expect(output).toMatchObject({ id: "f1" });
  });

  test("a chunked upload fails when Google never confirms the file", async () => {
    const megabyte = 1024 * 1024;
    const file = fileValueOf({
      name: "clip.mp4",
      mimeType: "video/mp4",
      bytes: new Uint8Array(6 * megabyte),
    });
    await expect(
      runAction(
        "drive.update_file_content",
        { fileId: "f1", content: { ...file, size: 7 * megabyte } },
        (request) =>
          request.method === "PATCH"
            ? {
                headers: {
                  location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=abc",
                },
              }
            : { status: 308 },
        { ...defaultLimits, maxFileBytes: 20 * megabyte },
      ),
    ).rejects.toThrow("was not uploaded");
  });

  test("create file refuses a file over the file limit", async () => {
    const file = fileValueOf({
      name: "clip.mp4",
      mimeType: "video/mp4",
      bytes: new Uint8Array(defaultLimits.maxFileBytes + 1),
    });
    await expect(runAction("drive.create_file", { content: file }, () => ({}))).rejects.toThrow(
      "a node can upload at most 5 MB",
    );
  });

  test("create file without content makes an empty file with a plain request", async () => {
    const { requests } = await runAction("drive.create_file", { name: "empty.txt" }, () => ({
      body: fileReply,
    }));
    expect(requests[0]?.json).toEqual({ name: "empty.txt" });
    expect(requests[0]?.bodyBytes).toBeUndefined();
  });

  test("create file refuses content over the limit", async () => {
    const content = "x".repeat(defaultLimits.maxHttpRequestBytes);
    await expect(
      runAction("drive.create_file", { name: "big.txt", content }, () => ({})),
    ).rejects.toThrow("larger than 5 MB");
  });

  test("update file content sends a media upload", async () => {
    const { requests } = await runAction(
      "drive.update_file_content",
      { fileId: "f1", content: "new text", mimeType: "text/plain" },
      () => ({ body: fileReply }),
    );
    const request = requests[0]!;
    expect(request.method).toBe("PATCH");
    expect(request.url).toStartWith("https://www.googleapis.com/upload/drive/v3/files/f1?");
    expect(urlOf(request).searchParams.get("uploadType")).toBe("media");
    expect(request.headers?.["Content-Type"]).toBe("text/plain");
    expect(textOfBytes(request.bodyBytes!)).toBe("new text");
  });

  test("create folder and copy file send the right metadata", async () => {
    const folder = await runAction(
      "drive.create_folder",
      { name: "Invoices", folderId: "p1" },
      () => ({
        body: fileReply,
      }),
    );
    expect(folder.requests[0]?.json).toEqual({
      name: "Invoices",
      mimeType: "application/vnd.google-apps.folder",
      parents: ["p1"],
    });
    const copy = await runAction(
      "drive.copy_file",
      { fileId: "f1", name: "Copy", folderId: "p2" },
      () => ({
        body: fileReply,
      }),
    );
    expect(copy.requests[0]?.url).toContain("/files/f1/copy");
    expect(copy.requests[0]?.json).toEqual({ name: "Copy", parents: ["p2"] });
  });

  test("update file renames, stars, trashes and moves", async () => {
    const rename = await runAction(
      "drive.update_file",
      { fileId: "f1", action: "rename", name: "New" },
      () => ({
        body: fileReply,
      }),
    );
    expect(rename.requests[0]).toMatchObject({ method: "PATCH", json: { name: "New" } });
    const trash = await runAction("drive.update_file", { fileId: "f1", action: "trash" }, () => ({
      body: fileReply,
    }));
    expect(trash.requests[0]?.json).toEqual({ trashed: true });
    const star = await runAction("drive.update_file", { fileId: "f1", action: "unstar" }, () => ({
      body: fileReply,
    }));
    expect(star.requests[0]?.json).toEqual({ starred: false });
    const move = await runAction(
      "drive.update_file",
      { fileId: "f1", action: "move", folderId: "dest" },
      (request) =>
        request.method === "GET"
          ? { body: { parents: ["old1", "dest", "old2"] } }
          : { body: fileReply },
    );
    const patch = urlOf(move.requests[1]!).searchParams;
    expect(patch.get("addParents")).toBe("dest");
    expect(patch.get("removeParents")).toBe("old1,old2");
  });

  test("update file validates what each action needs", () => {
    const definition = nodeOf("drive.update_file")!;
    expect(definition.validate({ fileId: "", action: "trash" })).toBe("Enter a file ID.");
    expect(definition.validate({ fileId: "f1", action: "rename", name: "" })).toBe(
      "Enter the new name.",
    );
    expect(definition.validate({ fileId: "f1", action: "move", folderId: "" })).toBe(
      "Enter the destination folder ID.",
    );
    expect(definition.validate({ fileId: "f1", action: "star" })).toBeNull();
  });

  test("share with a person sends the permission and returns the link", async () => {
    const { output, requests } = await runAction(
      "drive.share_file",
      { fileId: "f1", action: "add_user", email: "ada@example.com", role: "writer", notify: "no" },
      (request): Reply =>
        request.method === "POST"
          ? { body: { id: "p9", type: "user", role: "writer", emailAddress: "ada@example.com" } }
          : { body: { webViewLink: "https://drive.google.com/file/d/f1/view" } },
    );
    expect(requests[0]?.json).toEqual({
      type: "user",
      role: "writer",
      emailAddress: "ada@example.com",
    });
    expect(urlOf(requests[0]!).searchParams.get("sendNotificationEmail")).toBe("false");
    expect(output).toMatchObject({
      id: "p9",
      role: "writer",
      link: "https://drive.google.com/file/d/f1/view",
    });
  });

  test("share with anyone with the link only allows read and comment access", async () => {
    const { requests } = await runAction(
      "drive.share_file",
      { fileId: "f1", action: "add_link", role: "commenter" },
      () => ({ body: { id: "anyoneWithLink", type: "anyone", role: "commenter" } }),
    );
    expect(requests[0]?.json).toEqual({ type: "anyone", role: "commenter" });
    expect(urlOf(requests[0]!).searchParams.has("sendNotificationEmail")).toBe(false);
    await expect(
      runAction(
        "drive.share_file",
        { fileId: "f1", action: "add_link", role: "writer" },
        () => ({}),
      ),
    ).rejects.toThrow("only be a viewer or a commenter");
    await expect(
      runAction(
        "drive.share_file",
        { fileId: "f1", action: "add_user", email: "nope" },
        () => ({}),
      ),
    ).rejects.toThrow("not an email address");
  });

  test("share lists and removes access", async () => {
    const listed = await runAction("drive.share_file", { fileId: "f1", action: "list" }, () => ({
      body: {
        permissions: [{ id: "p1", type: "user", role: "owner", emailAddress: "me@example.com" }],
      },
    }));
    expect(listed.output).toMatchObject({ count: 1 });
    const removed = await runAction(
      "drive.share_file",
      { fileId: "f1", action: "remove", permissionId: "anyoneWithLink" },
      () => ({ status: 204, body: "" }),
    );
    expect(removed.requests[0]).toMatchObject({ method: "DELETE" });
    expect(removed.requests[0]?.url).toContain("/files/f1/permissions/anyoneWithLink");
    expect(removed.output).toEqual({ removed: true, permissionId: "anyoneWithLink" });
  });

  test("explains common Google failures", async () => {
    const failing = (status: number, error: JsonValue) => () => ({ status, body: { error } });
    await expect(
      runAction(
        "drive.get_file",
        { fileId: "f1" },
        failing(403, { message: "x", errors: [{ reason: "storageQuotaExceeded" }] }),
      ),
    ).rejects.toThrow("storage is full");
    await expect(
      runAction(
        "drive.get_file",
        { fileId: "f1" },
        failing(403, {
          message: "Insufficient Permission",
          status: "PERMISSION_DENIED",
          details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
        }),
      ),
    ).rejects.toThrow("include the drive.readonly scope");
    await expect(
      runAction(
        "drive.get_file",
        { fileId: "f1" },
        failing(403, { message: "API disabled", errors: [{ reason: "accessNotConfigured" }] }),
      ),
    ).rejects.toThrow("Google Drive API is not turned on");
    await expect(
      runAction(
        "drive.get_file",
        { fileId: "f1" },
        failing(404, { message: "File not found: f1." }),
      ),
    ).rejects.toThrow("Google Drive could not find it");
  });

  test("test checks the connected account", async () => {
    const { http } = fakeHttp((request) =>
      request.url.includes("openidconnect") ? { body: { email: "me@example.com" } } : {},
    );
    expect(
      await installOf("drive", "account")?.test?.({ values: installedValues(), http, net: noNet }),
    ).toBe("Connected as me@example.com.");
  });
});

describe("drive hardening", () => {
  const reply = () => ({ body: { id: "f1", name: "a.csv", mimeType: "text/csv" } });

  test("update file content refuses a blank value without calling Drive", async () => {
    for (const content of ["", "  ", null]) {
      await expect(
        runAction("drive.update_file_content", { fileId: "f1", content }, reply),
      ).rejects.toThrow("would empty the file");
    }
  });

  test("update file content keeps the type the file already has", async () => {
    const { requests } = await runAction(
      "drive.update_file_content",
      { fileId: "f1", content: "a,b" },
      reply,
    );
    expect(requests.map((request) => request.method)).toEqual(["GET", "PATCH"]);
    expect(requests[1]?.headers?.["Content-Type"]).toBe("text/csv");
  });

  test("a file type with a line break never reaches the headers", async () => {
    const file = fileValueOf({
      name: "a.txt",
      mimeType: "text/plain\r\nX-Evil: 1",
      bytes: bytesOfText("a"),
    });
    await expect(
      runAction("drive.update_file_content", { fileId: "f1", content: file }, reply),
    ).rejects.toThrow("control characters");
  });

  test("a fullText search is not sorted", async () => {
    const full = await runAction("drive.search_files", { query: "fullText contains 'a'" }, reply);
    expect(urlOf(full.requests[0]!).searchParams.has("orderBy")).toBe(false);
    const named = await runAction("drive.search_files", { query: "name = 'fullText'" }, reply);
    expect(urlOf(named.requests[0]!).searchParams.get("orderBy")).toBe("modifiedTime desc");
  });

  test("a quote straight after a word cannot close the parentheses", async () => {
    await expect(
      runAction(
        "drive.search_files",
        { query: "name contains'a ' ) or ( name contains ' b'" },
        reply,
      ),
    ).rejects.toThrow("without its pair");
  });
});

async function runPoll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf(type);
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error(`${type} is not a poll trigger.`);
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests: requests.filter((item) => !item.url.includes("oauth2")) };
}

function listed(id: string, time: string, field = "createdTime"): JsonValue {
  return {
    ...fileReply,
    id,
    createdTime: "2026-01-01T00:00:00.000Z",
    modifiedTime: "2026-01-01T00:00:00.000Z",
    [field]: time,
  };
}

function idsOf(items: JsonValue[]) {
  return items.map((item) => (item as { id: string }).id);
}

describe("drive triggers", () => {
  const since = "2026-01-15T09:00:00.000Z";

  test("both are poll triggers that check every 5 minutes by default", () => {
    for (const type of ["drive.new_file", "drive.file_updated"]) {
      expect(nodeOf(type)?.trigger?.kind).toBe("poll");
      expect(nodeOf(type)?.pollMinutes({})).toBe(5);
    }
  });

  test("the first check starts from now and starts no run", async () => {
    const before = Date.now();
    const first = await runPoll("drive.new_file", {}, null, () => ({
      body: { files: [listed("f1", "2026-01-01T00:00:00.000Z")] },
    }));
    expect(first.items).toEqual([]);
    const state = first.state as { since: string; ids: string[] };
    expect(Date.parse(state.since)).toBeGreaterThanOrEqual(before);
    expect(state.ids).toEqual([]);
  });

  test("new file searches by creation time and hands files out once, oldest first", async () => {
    const files = [
      listed("f2", "2026-01-15T09:00:00.000Z"),
      listed("f3", "2026-01-15T09:05:00.000Z"),
      listed("f4", "2026-01-15T09:05:00.000Z"),
    ];
    const second = await runPoll(
      "drive.new_file",
      { folderId: "https://drive.google.com/drive/folders/folder-1" },
      { since, ids: ["f2"] },
      () => ({ body: { files } }),
      2,
    );
    const query = urlOf(second.requests[0]!).searchParams;
    expect(query.get("q")).toBe(
      `mimeType != 'application/vnd.google-apps.folder' and trashed = false and createdTime >= '${since}' and 'folder-1' in parents`,
    );
    expect(query.get("orderBy")).toBe("createdTime");
    expect(query.get("pageSize")).toBe("3");
    expect(idsOf(second.items)).toEqual(["f3", "f4"]);
    expect(second.items[0]).toMatchObject({ name: "report.csv", isFolder: false, size: 12 });
    expect(second.state).toEqual({ since: "2026-01-15T09:05:00.000Z", ids: ["f3", "f4"] });
    const third = await runPoll("drive.new_file", {}, second.state, () => ({ body: { files } }));
    expect(third.items).toEqual([]);
    expect(third.state).toEqual(second.state);
  });

  test("new file can watch folders, or files and folders", async () => {
    const queryFor = async (kind: string) => {
      const { requests } = await runPoll("drive.new_file", { kind }, { since, ids: [] }, () => ({
        body: { files: [] },
      }));
      return urlOf(requests[0]!).searchParams.get("q");
    };
    expect(await queryFor("folders")).toStartWith(
      "mimeType = 'application/vnd.google-apps.folder' and ",
    );
    expect(await queryFor("any")).toBe(`trashed = false and createdTime >= '${since}'`);
  });

  test("file updated follows the change time, for every file or for one", async () => {
    const all = await runPoll("drive.file_updated", {}, { since, ids: [] }, () => ({
      body: { files: [listed("f1", "2026-01-15T10:00:00.000Z", "modifiedTime")] },
    }));
    expect(urlOf(all.requests[0]!).searchParams.get("orderBy")).toBe("modifiedTime");
    expect(idsOf(all.items)).toEqual(["f1"]);
    const route: Route = () => ({ body: listed("f9", "2026-01-15T10:00:00.000Z", "modifiedTime") });
    const one = await runPoll("drive.file_updated", { fileId: "f9" }, { since, ids: [] }, route);
    expect(urlOf(one.requests[0]!).pathname).toEndWith("/files/f9");
    expect(idsOf(one.items)).toEqual(["f9"]);
    const again = await runPoll("drive.file_updated", { fileId: "f9" }, one.state, route);
    expect(again.items).toEqual([]);
  });

  test("more files at one timestamp than a page holds do not stop the cursor", async () => {
    const files = [
      ...Array.from({ length: 130 }, (_, index) =>
        listed(`same${String(index).padStart(3, "0")}`, since),
      ),
      listed("f9", "2026-01-15T09:05:00.000Z"),
    ];
    const route: Route = (request) => {
      const query = urlOf(request).searchParams;
      const start = Number(query.get("pageToken") ?? 0);
      const end = start + Number(query.get("pageSize"));
      return {
        body: {
          files: files.slice(start, end),
          ...(end < files.length ? { nextPageToken: String(end) } : {}),
        },
      };
    };
    let state: JsonValue = { since, ids: [] };
    const seen: string[] = [];
    for (let check = 0; check < 8; check++) {
      const result = await runPoll("drive.new_file", {}, state, route);
      seen.push(...idsOf(result.items));
      state = result.state;
    }
    expect(seen).toHaveLength(131);
    expect(new Set(seen).size).toBe(131);
    expect(seen.at(-1)).toBe("f9");
  });
});
