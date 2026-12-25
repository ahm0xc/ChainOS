import { describe, expect, test } from "bun:test";

import { defaultLimits } from "../types.ts";
import { createPluginHttp } from "./context.ts";

describe("plugin request size", () => {
  const http = createPluginHttp({
    hosts: ["api.example.com"],
    pluginName: "Example",
    limits: { ...defaultLimits, maxHttpRequestBytes: 16 },
  });
  const url = "https://api.example.com/";

  test("caps text, JSON and byte bodies by their bytes", async () => {
    for (const body of [
      { body: "é".repeat(9) },
      { json: { value: "x".repeat(16) } },
      { bodyBytes: new Uint8Array(17) },
    ]) {
      await expect(http.request({ method: "POST", url, ...body })).rejects.toThrow(
        "The request body is larger than",
      );
    }
  });
});
