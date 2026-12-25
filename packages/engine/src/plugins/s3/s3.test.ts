import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { resolveDeep } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf } from "../registry.ts";
import { connectionOf, urlOf } from "./api.ts";
import { md5Base64 } from "./md5.ts";
import { maxPagesPerCheck, maxSeenFiles } from "./poll.ts";
import { presignUrl, signRequest } from "./sigv4.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  const answer = (input: PluginHttpRequest) => {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? "" };
  };
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => answer(input),
      downloadFile: async (
        input: PluginHttpRequest,
        file: { name: string },
      ): Promise<HttpFileResponse> => ({
        ...answer(input),
        file: fileValueOf({
          name: file.name,
          mimeType: "text/plain",
          bytes: new Uint8Array([104, 105]),
        }),
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const aws = { accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret", bucket: "docs" };
const custom = { ...aws, endpoint: "https://account.r2.cloudflarestorage.com", region: "auto" };
const webhook = { webhookSecret: "a-long-enough-secret" };
const credentials = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "us-east-1",
};
const exampleNow = new Date("2013-05-24T00:00:00Z");

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = aws,
  limits = defaultLimits,
  variables: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(`s3.${type}`);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const evaluate = async (expression: string) => variables[expression] ?? null;
  const resolved = await resolveDeep(config, evaluate);
  const result = await definition.run({
    config: definition.config.parse(resolved),
    node: { config },
    evaluate,
    installed,
    http: fake.http,
    files: createPluginFiles({ limits: { ...limits, maxFileBytes: 64 * 1024 * 1024 } }),
    limits,
  } as never);
  return {
    output: result.output as Record<string, JsonValue>,
    handles: result.handles,
    requests: fake.requests,
  };
}

async function poll(
  state: JsonValue,
  replies: Reply[],
  config: Record<string, JsonValue> = {},
  limit = 20,
) {
  const definition = nodeOf("s3.file_changed");
  if (!definition?.trigger?.poll) throw new Error("The trigger is not registered.");
  const fake = fakeHttp(replies);
  const result = await definition.trigger.poll.poll({
    config: definition.config.parse(config),
    installed: aws,
    http: fake.http,
    state,
    limit,
  } as never);
  return { ...result, requests: fake.requests };
}

function deliver(
  body: JsonValue,
  config: Record<string, JsonValue> = {},
  headers: Record<string, string> = { "x-chainos-secret": webhook.webhookSecret },
) {
  const definition = nodeOf("s3.bucket_event");
  if (!definition?.trigger?.webhook) throw new Error("The trigger is not registered.");
  return definition.trigger.webhook.parse({
    request: { method: "POST", headers, query: {}, body, text: JSON.stringify(body) },
    config: definition.config.parse(config),
    installed: webhook,
  });
}

type Listed = { key: string; at: string };

function listing(objects: Listed[], extra = "") {
  const contents = objects.map(
    ({ key, at }) =>
      `<Contents><Key>${key}</Key><LastModified>${at}</LastModified><ETag>&quot;e&quot;</ETag><Size>3</Size></Contents>`,
  );
  return {
    body: `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${extra !== ""}</IsTruncated>${contents.join("")}${extra}</ListBucketResult>`,
  };
}

const more = (token: string) => `<NextContinuationToken>${token}</NextContinuationToken>`;

describe("s3 signing", () => {
  test("matches the published GET Object example", async () => {
    const headers = await signRequest({
      credentials,
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: { Range: "bytes=0-9" },
      now: exampleNow,
    });
    expect(headers.Authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  test("matches the published List Objects example, which has a query", async () => {
    const headers = await signRequest({
      credentials,
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/"),
      query: [
        ["prefix", "J"],
        ["max-keys", "2"],
      ],
      now: exampleNow,
    });
    expect(headers.Authorization).toEndWith(
      "Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7",
    );
  });

  test("matches the published presigned URL example", async () => {
    const url = await presignUrl({
      credentials,
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      expiresIn: 86400,
      now: exampleNow,
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  test.each([0, 1, 55, 56, 63, 64, 65, 1000])("MD5 of %i bytes matches node", (length) => {
    const bytes = new Uint8Array(length).map((_, index) => index % 251);
    expect(md5Base64(bytes)).toBe(createHash("md5").update(bytes).digest("base64"));
  });
});

describe("s3 addresses", () => {
  const address = (values: InstallValues, bucket: string, key?: string) =>
    urlOf(connectionOf(values), bucket, key).toString();

  test("AWS is virtual-hosted when the bucket name allows it", () => {
    expect(address(aws, "docs", "a.txt")).toBe("https://docs.s3.us-east-1.amazonaws.com/a.txt");
    expect(address({ ...aws, region: "eu-west-1" }, "a.b", "x")).toBe(
      "https://s3.eu-west-1.amazonaws.com/a.b/x",
    );
    expect(address({ ...aws, region: "cn-north-1" }, "docs")).toBe(
      "https://docs.s3.cn-north-1.amazonaws.com.cn/",
    );
  });

  test("custom endpoints are path-style and keep their base path", () => {
    expect(address(custom, "docs", "a.txt")).toBe(
      "https://account.r2.cloudflarestorage.com/docs/a.txt",
    );
    expect(address({ ...custom, endpoint: "http://minio.local:9000/" }, "docs", "a")).toBe(
      "http://minio.local:9000/docs/a",
    );
    expect(
      address({ ...custom, endpoint: "https://x.supabase.co/storage/v1/s3" }, "docs", "a"),
    ).toBe("https://x.supabase.co/storage/v1/s3/docs/a");
  });

  test("the URL style can be forced", () => {
    expect(address({ ...aws, urlStyle: "path" }, "docs", "a")).toBe(
      "https://s3.us-east-1.amazonaws.com/docs/a",
    );
    expect(address({ ...custom, urlStyle: "virtual" }, "docs", "a")).toBe(
      "https://docs.account.r2.cloudflarestorage.com/a",
    );
    expect(() => address({ ...custom, urlStyle: "virtual" }, "a.b")).toThrow("path-style");
  });

  test("keys with spaces, unicode, slashes and symbols are encoded", () => {
    expect(address(custom, "docs", "my folder/ünï (1)+#?.txt")).toBe(
      "https://account.r2.cloudflarestorage.com/docs/my%20folder/%C3%BCn%C3%AF%20%281%29%2B%23%3F.txt",
    );
  });

  test("a key taken from a value is used exactly, and typed padding is still dropped", async () => {
    const keyOfRequest = async (key: string) => {
      const { output } = await runAction("delete_file", { key }, [], aws, defaultLimits, {
        found: "/in/a ",
      });
      return output.key;
    };
    expect(await keyOfRequest("{{ found }}")).toBe("/in/a ");
    expect(await keyOfRequest(" /archive/{{ found }} ")).toBe("archive//in/a ");
    expect(await keyOfRequest(" /typed.txt ")).toBe("typed.txt");
    const exact = await runAction("delete_file", { key: "{{ found }}" }, [], aws, defaultLimits, {
      found: "/in/a ",
    });
    expect(exact.requests[0]?.url).toBe("https://docs.s3.us-east-1.amazonaws.com//in/a%20");
  });

  test("a line break inside a value does not add a key to delete", async () => {
    const reply = { body: "<DeleteResult></DeleteResult>" };
    const variables = { name: "a.txt\nsecret.txt", listed: ["/x ", { key: "y" }] };
    const sent = async (keys: string) => {
      const { requests } = await runAction(
        "delete_files",
        { keys },
        [reply],
        aws,
        defaultLimits,
        variables,
      );
      return new TextDecoder().decode(requests[0]!.bodyBytes);
    };
    expect(await sent("tmp/{{ name }}\n/other")).toContain(
      "<Object><Key>tmp/a.txt&#10;secret.txt</Key></Object><Object><Key>other</Key></Object>",
    );
    expect(await sent("{{ name }}")).toContain(
      "<Delete><Object><Key>a.txt&#10;secret.txt</Key></Object></Delete>",
    );
    expect(await sent("{{ listed }}")).toContain(
      "<Object><Key>/x </Key></Object><Object><Key>y</Key></Object>",
    );
  });

  test("dot parts and bad bucket names are refused", async () => {
    await expect(runAction("delete_file", { key: "a/../b" })).rejects.toThrow(". or ..");
    await expect(runAction("delete_file", { bucket: "a/b", key: "x" })).rejects.toThrow(
      "not a bucket name",
    );
    await expect(runAction("delete_file", { bucket: "evil.com#", key: "x" })).rejects.toThrow(
      "not a bucket name",
    );
  });
});

describe("s3 connection", () => {
  const run = (values: InstallValues, replies: Reply[]) => {
    const fake = fakeHttp(replies);
    const result = installOf("s3", "access_key")?.test?.({ values, http: fake.http } as never);
    return { result, requests: fake.requests };
  };

  test("lists one object of the default bucket", async () => {
    const { result, requests } = run(custom, [listing([])]);
    expect(await result).toBe("Connected to the bucket docs on account.r2.cloudflarestorage.com.");
    expect(requests[0]?.url).toBe(
      "https://account.r2.cloudflarestorage.com/docs?list-type=2&max-keys=1",
    );
    expect(requests[0]?.sameOrigin).toBe(true);
    expect(requests[0]?.headers?.Authorization).toContain("/auto/s3/aws4_request");
  });

  test("lists buckets without one, and shows the provider's error", async () => {
    const { result } = run({ ...aws, bucket: "" }, [
      {
        body: "<ListAllMyBucketsResult><Buckets><Bucket><Name>a</Name></Bucket></Buckets></ListAllMyBucketsResult>",
      },
    ]);
    expect(await result).toBe("Connected to s3.us-east-1.amazonaws.com. The key can see 1 bucket.");
    await expect(
      run(aws, [
        {
          status: 403,
          body: "<Error><Code>SignatureDoesNotMatch</Code><Message>Check your key &amp; secret.</Message></Error>",
        },
      ]).result,
    ).rejects.toThrow("SignatureDoesNotMatch: Check your key & secret. (status 403)");
  });
});

describe("s3 actions", () => {
  test("uploads a small file in one request", async () => {
    const file = fileValueOf({
      name: "a.txt",
      mimeType: "text/plain",
      bytes: new Uint8Array([104, 105]),
    });
    const { requests, output } = await runAction(
      "upload_file",
      {
        key: "/my folder/a b.txt",
        file,
        metadata: [{ key: "Owner", value: "ada" }],
        cacheControl: "max-age=60",
        publicRead: "yes",
      },
      [{ headers: { etag: '"abc"' } }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url).toBe("https://docs.s3.us-east-1.amazonaws.com/my%20folder/a%20b.txt");
    expect(requests[0]?.headers).toMatchObject({
      "Content-Type": "text/plain",
      "Cache-Control": "max-age=60",
      "x-amz-meta-owner": "ada",
      "x-amz-acl": "public-read",
    });
    expect(requests[0]?.bodyBytes).toEqual(new Uint8Array([104, 105]));
    expect(output).toMatchObject({ etag: "abc", size: 2, key: "my folder/a b.txt" });
  });

  const large = fileValueOf({
    name: "big.bin",
    mimeType: "application/octet-stream",
    bytes: new Uint8Array(11 * 1024 * 1024),
  });
  const started = {
    body: "<InitiateMultipartUploadResult><UploadId>up 1</UploadId></InitiateMultipartUploadResult>",
  };
  const part = { headers: { etag: '"p"' } };

  test("uploads a large file in parts", async () => {
    const { requests, output } = await runAction("upload_file", { key: "big.bin", file: large }, [
      started,
      part,
      part,
      part,
      {
        body: '<CompleteMultipartUploadResult><ETag>"done-3"</ETag></CompleteMultipartUploadResult>',
      },
    ]);
    expect(requests.map((request) => `${request.method} ${new URL(request.url).search}`)).toEqual([
      "POST ?uploads=",
      "PUT ?partNumber=1&uploadId=up%201",
      "PUT ?partNumber=2&uploadId=up%201",
      "PUT ?partNumber=3&uploadId=up%201",
      "POST ?uploadId=up%201",
    ]);
    expect(requests.slice(1, 4).map((request) => request.bodyBytes?.byteLength)).toEqual([
      5 * 1024 * 1024,
      5 * 1024 * 1024,
      1024 * 1024,
    ]);
    expect(new TextDecoder().decode(requests[4]?.bodyBytes)).toContain(
      "<Part><PartNumber>3</PartNumber><ETag>&quot;p&quot;</ETag></Part>",
    );
    expect(output.etag).toBe("done-3");
  });

  test.each([
    ["a part fails", [started, part, { status: 500 }]],
    [
      "completing answers 200 with an error",
      [started, part, part, part, { body: "<Error><Code>InternalError</Code></Error>" }],
    ],
  ])("aborts the upload when %s", async (_, replies) => {
    const definition = nodeOf("s3.upload_file")!;
    const fake = fakeHttp(replies);
    await expect(
      definition.run!({
        config: definition.config.parse({ key: "big.bin", file: large }),
        node: { config: { key: "big.bin" } },
        installed: aws,
        http: fake.http,
        files: createPluginFiles({ limits: defaultLimits }),
        limits: defaultLimits,
      } as never),
    ).rejects.toThrow("rejected");
    expect(fake.requests.at(-1)?.method).toBe("DELETE");
    expect(fake.requests.at(-1)?.url).toEndWith("/big.bin?uploadId=up%201");
  });

  test("saves text and JSON with a fitting content type", async () => {
    const json = await runAction("upload_text", { key: "a", content: { a: 1 } });
    expect(json.requests[0]?.headers?.["Content-Type"]).toBe("application/json; charset=utf-8");
    expect(new TextDecoder().decode(json.requests[0]?.bodyBytes)).toBe('{\n  "a": 1\n}');
    const csv = await runAction("upload_text", { key: "a.csv", content: "é" });
    expect(csv.requests[0]?.headers?.["Content-Type"]).toBe("text/csv; charset=utf-8");
    expect(csv.output.size).toBe(2);
  });

  test("downloads a file with its details", async () => {
    const { output } = await runAction("download_file", { key: "x/a.txt" }, [
      { headers: { etag: '"e"', "x-amz-meta-owner": "ada", "content-type": "text/plain" } },
    ]);
    expect(output).toMatchObject({
      file: { name: "a.txt", size: 2 },
      etag: "e",
      metadata: { owner: "ada" },
    });
  });

  test("file info branches on whether the file exists", async () => {
    const found = await runAction("get_file_info", { key: "a" }, [
      {
        headers: {
          "content-length": "12",
          "last-modified": "Thu, 15 Jan 2026 09:30:00 GMT",
        },
      },
    ]);
    expect(found.handles).toEqual(["found"]);
    expect(found.requests[0]?.method).toBe("HEAD");
    expect(found.output).toMatchObject({ size: 12, lastModified: "2026-01-15T09:30:00.000Z" });

    const missing = await runAction("get_file_info", { key: "a" }, [{ status: 404 }, listing([])]);
    expect(missing.handles).toEqual(["not_found"]);
    expect(missing.output.found).toBe(false);

    await expect(
      runAction("get_file_info", { key: "a" }, [
        { status: 404 },
        { status: 404, body: "<Error><Code>NoSuchBucket</Code></Error>" },
      ]),
    ).rejects.toThrow("NoSuchBucket");
    await expect(runAction("get_file_info", { key: "a" }, [{ status: 403 }])).rejects.toThrow(
      "status 403",
    );
  });

  test("lists folders and passes the continuation token", async () => {
    const { requests, output } = await runAction(
      "list_files",
      { prefix: "2026", folders: "yes", limit: "1", token: "a+b=" },
      [
        listing(
          [{ key: "2026/a &amp; b.txt", at: "2026-01-01T00:00:00Z" }],
          `<CommonPrefixes><Prefix>2026/jan/</Prefix></CommonPrefixes>${more("next")}`,
        ),
      ],
    );
    const url = new URL(requests[0]!.url);
    expect(url.searchParams.get("prefix")).toBe("2026/");
    expect(url.searchParams.get("delimiter")).toBe("/");
    expect(url.searchParams.get("continuation-token")).toBe("a+b=");
    expect(output).toMatchObject({
      files: [{ key: "2026/a & b.txt", size: 3, etag: "e" }],
      folders: ["2026/jan/"],
      nextToken: "next",
      hasMore: true,
    });
  });

  test("copies and moves with an encoded source", async () => {
    const copied = { body: '<CopyObjectResult><ETag>"c"</ETag></CopyObjectResult>' };
    const moved = await runAction(
      "move_file",
      { sourceKey: "in/a b.txt", destinationBucket: "archive", destinationKey: "a.txt" },
      [copied, { status: 204 }],
    );
    expect(moved.requests[0]?.headers?.["x-amz-copy-source"]).toBe("/docs/in/a%20b.txt");
    expect(moved.requests[0]?.url).toBe("https://archive.s3.us-east-1.amazonaws.com/a.txt");
    expect(moved.requests[1]?.method).toBe("DELETE");
    expect(moved.requests[1]?.url).toBe("https://docs.s3.us-east-1.amazonaws.com/in/a%20b.txt");
    await expect(runAction("move_file", { sourceKey: "a", destinationKey: "a" })).rejects.toThrow(
      "same file",
    );
  });

  test("a failed copy keeps the original", async () => {
    const definition = nodeOf("s3.move_file")!;
    const fake = fakeHttp([{ body: "<Error><Code>InternalError</Code></Error>" }]);
    await expect(
      definition.run!({
        config: definition.config.parse({ sourceKey: "a", destinationKey: "b" }),
        node: { config: { sourceKey: "a", destinationKey: "b" } },
        installed: aws,
        http: fake.http,
      } as never),
    ).rejects.toThrow("InternalError");
    expect(fake.requests).toHaveLength(1);
  });

  test("deletes many keys and reports failures", async () => {
    const { requests, output } = await runAction("delete_files", { keys: "a&<b\n\n/c\n" }, [
      {
        body: "<DeleteResult><Deleted><Key>a&amp;&lt;b</Key></Deleted><Error><Key>c</Key><Code>AccessDenied</Code><Message>No</Message></Error></DeleteResult>",
      },
    ]);
    const body = requests[0]!.bodyBytes!;
    expect(new TextDecoder().decode(body)).toContain(
      "<Object><Key>a&amp;&lt;b</Key></Object><Object><Key>c</Key></Object>",
    );
    expect(requests[0]?.url).toEndWith("/?delete=");
    expect(requests[0]?.headers?.["Content-MD5"]).toBe(md5Base64(body));
    expect(output).toMatchObject({
      deleted: ["a&<b"],
      failed: [{ key: "c", code: "AccessDenied", message: "No" }],
      deletedCount: 1,
      failedCount: 1,
    });
  });

  test("deletes more than 1000 keys in batches", async () => {
    const keys = Array.from({ length: 1001 }, (_, index) => `k${index}`);
    const empty = { body: "<DeleteResult></DeleteResult>" };
    const { requests } = await runAction("delete_files", { keys }, [empty, empty]);
    expect(requests).toHaveLength(2);
  });

  test("signs a link without sending a request", async () => {
    const { output, requests } = await runAction("create_signed_url", { key: "a b.txt" });
    expect(requests).toHaveLength(0);
    expect(output.url).toContain("https://docs.s3.us-east-1.amazonaws.com/a%20b.txt?X-Amz-");
    expect(output.url).toContain("X-Amz-Expires=3600");
    await expect(runAction("create_signed_url", { key: "a", expiresIn: "604801" })).rejects.toThrow(
      "604800",
    );
  });
});

const jan = "2026-01-01T00:00:00.000Z";
const feb = "2026-02-01T00:00:00.000Z";
const mar = "2026-03-01T00:00:00.000Z";

describe("s3 file added or updated trigger", () => {
  const yearBefore = (time: string) => time.replace("2026", "2025");

  test("the first check pages through and remembers the newest day of files", async () => {
    const result = await poll(null, [
      listing([{ key: "b", at: feb }], more("t")),
      listing([
        { key: "c", at: feb },
        { key: "d", at: jan },
      ]),
    ]);
    expect(result.items).toEqual([]);
    expect(result.state).toEqual({
      floor: "2026-01-31T00:00:00.000Z",
      seen: [
        ["b", feb, "e"],
        ["c", feb, "e"],
      ],
    });
    expect(new URL(result.requests[1]!.url).searchParams.get("continuation-token")).toBe("t");
    expect((await poll(null, [listing([])])).state).toEqual({
      floor: "1970-01-01T00:00:00.000Z",
      seen: [],
    });
  });

  test("returns the oldest first, up to the limit, without losing ties", async () => {
    const files = listing([
      { key: "a", at: mar },
      { key: "b", at: feb },
      { key: "c", at: feb },
      { key: "d", at: feb },
      { key: "old", at: jan },
    ]);
    const start = { floor: feb, seen: [["b", feb, "e"]] };
    const first = await poll(start, [files], {}, 1);
    expect(first.items).toMatchObject([{ key: "c", bucket: "docs", size: 3, etag: "e" }]);
    const second = await poll(first.state, [files], {}, 2);
    expect(second.items).toMatchObject([{ key: "d" }, { key: "a" }]);
    const third = await poll(second.state, [files]);
    expect(third.items).toEqual([]);
    expect(third.state).toEqual(second.state);
  });

  test("finds a file dated before files it already reported", async () => {
    const early = "2026-02-01T08:00:00.000Z";
    const late = "2026-02-01T09:00:00.000Z";
    const first = await poll(null, [listing([{ key: "quick", at: late }])]);
    const second = await poll(first.state, [
      listing([
        { key: "big", at: early },
        { key: "quick", at: late },
      ]),
    ]);
    expect(second.items).toMatchObject([{ key: "big" }]);
    const third = await poll(second.state, [
      listing([
        { key: "big", at: early },
        { key: "quick", at: late },
        { key: "ancient", at: yearBefore(late) },
      ]),
    ]);
    expect(third.items).toEqual([]);
  });

  test("moves on from a state that only recorded the newest time", async () => {
    const files = listing([
      { key: "older", at: "2026-01-31T12:00:00.000Z" },
      { key: "seen", at: feb },
      { key: "tied", at: feb },
    ]);
    const result = await poll({ since: feb, keys: ["seen"] }, [files]);
    expect(result.items).toMatchObject([{ key: "tied" }]);
    expect((await poll(result.state, [files])).items).toEqual([]);
  });

  test("remembers a bounded number of files and reports each only once", async () => {
    const files = Array.from({ length: maxSeenFiles + 5 }, (_, index) => ({
      key: `f${String(index).padStart(5, "0")}`,
      at: new Date(Date.parse(feb) + index * 1000).toISOString(),
    }));
    const first = await poll(null, [listing(files)]);
    expect((first.state as { seen: unknown[] }).seen).toHaveLength(maxSeenFiles);
    expect((await poll(first.state, [listing(files)])).items).toEqual([]);
  });

  test("filters by suffix and skips folder markers", async () => {
    const result = await poll(
      { since: jan, keys: [] },
      [
        listing([
          { key: "a.csv", at: feb },
          { key: "b.txt", at: feb },
          { key: "x/", at: feb },
        ]),
      ],
      { suffix: ".csv", prefix: "in/" },
    );
    expect(result.items).toMatchObject([
      { key: "a.csv", url: "https://docs.s3.us-east-1.amazonaws.com/a.csv" },
    ]);
    expect(new URL(result.requests[0]!.url).searchParams.get("prefix")).toBe("in/");
  });

  test("fails instead of missing files past the page cap", async () => {
    const pages = Array.from({ length: maxPagesPerCheck }, (_, index) =>
      listing([], more(String(index))),
    );
    await expect(poll({ since: jan, keys: [] }, pages)).rejects.toThrow("narrower prefix");
  });
});

const notification: JsonValue = {
  EventName: "s3:ObjectCreated:Put",
  Records: [
    {
      eventName: "s3:ObjectCreated:Put",
      eventTime: jan,
      s3: {
        bucket: { name: "docs" },
        object: { key: "in/a+b%2B%C3%BC.txt", size: 4, eTag: "e" },
      },
    },
    {
      eventName: "ObjectRemoved:Delete",
      eventTime: jan,
      s3: { bucket: { name: "docs" }, object: { key: "out/c" } },
    },
  ],
};

const bridged = {
  "detail-type": "Object Created",
  source: "aws.s3",
  time: jan,
  detail: { bucket: { name: "docs" }, object: { key: "in/a+b c.txt", size: 4, etag: "e" } },
};

const created = {
  type: "created",
  eventName: "ObjectCreated:Put",
  bucket: "docs",
  key: "in/a b+ü.txt",
  size: 4,
  etag: "e",
  eventTime: jan,
};

describe("s3 bucket event trigger", () => {
  test("normalizes an S3 notification and keeps every record", async () => {
    const result = await deliver(notification);
    expect(result).toMatchObject({ payload: created });
    expect(result).toMatchObject({
      payload: { events: [created, { type: "deleted", key: "out/c", size: null }] },
    });
  });

  test("normalizes an EventBridge event without decoding its key", async () => {
    expect(await deliver(bridged)).toMatchObject({
      payload: { ...created, eventName: "Object Created", key: "in/a+b c.txt" },
    });
  });

  test("accepts MinIO's bearer token", async () => {
    const headers = { authorization: `Bearer ${webhook.webhookSecret}` };
    expect(await deliver(bridged, {}, headers)).toHaveProperty("payload");
  });

  test("refuses a wrong or missing secret", async () => {
    const wrong: Record<string, string>[] = [
      { "x-chainos-secret": "a-long-enough-secreT" },
      { authorization: "Bearer nope" },
      {},
    ];
    for (const headers of wrong) {
      expect(await deliver(bridged, {}, headers)).toMatchObject({ response: { status: 401 } });
    }
  });

  test("skips filtered events and test events", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    expect(await deliver(bridged, { event: "deleted" })).toMatchObject(skipped);
    expect(await deliver(notification, { prefix: "none/" })).toMatchObject(skipped);
    expect(await deliver({ Event: "s3:TestEvent" })).toMatchObject(skipped);
    expect(await deliver(notification, { event: "deleted" })).toMatchObject({
      payload: { key: "out/c", events: [{ key: "out/c" }] },
    });
  });

  test("rejects a body that is not an event", () => {
    expect(() => deliver({ hello: true })).toThrow("S3 event");
  });
});
