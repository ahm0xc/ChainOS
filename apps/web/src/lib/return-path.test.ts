import { describe, expect, test } from "bun:test";

import { sameOriginReturnPath, templateShareReturnPath, withReturnQuery } from "./return-path";

describe("sameOriginReturnPath", () => {
  test("accepts a relative path on this origin", () => {
    expect(sameOriginReturnPath("/p/demo/wf_1")).toBe("/p/demo/wf_1");
    expect(sameOriginReturnPath("/p/demo/wf_1?tab=nodes")).toBe("/p/demo/wf_1?tab=nodes");
  });

  test("rejects absolute, protocol-relative and escaped paths", () => {
    expect(sameOriginReturnPath("https://evil.example/p")).toBeNull();
    expect(sameOriginReturnPath("//evil.example/p")).toBeNull();
    expect(sameOriginReturnPath("/\\evil.example")).toBeNull();
    expect(sameOriginReturnPath("\\p\\demo")).toBeNull();
    expect(sameOriginReturnPath("p/demo")).toBeNull();
    expect(sameOriginReturnPath("/p/demo://x")).toBeNull();
  });
});

describe("templateShareReturnPath", () => {
  test("keeps a share path and drops anything else", () => {
    expect(templateShareReturnPath("/t/abc123")).toBe("/t/abc123");
    expect(templateShareReturnPath("/templates")).toBeNull();
    expect(templateShareReturnPath("/t/")).toBeNull();
    expect(templateShareReturnPath("//evil.example/t/abc")).toBeNull();
  });
});

describe("withReturnQuery", () => {
  test("adds query values to a safe path", () => {
    expect(withReturnQuery("/p/demo/wf_1", { connectedInstall: "inst_1" })).toBe(
      "/p/demo/wf_1?connectedInstall=inst_1",
    );
  });
});
