import { describe, expect, test } from "bun:test";

import { matchesDirectorySearch, pluginIdsOf } from "./directory-search";

const item = {
  name: "Notify Discord",
  summary: "Post a message when a form is submitted.",
  creatorName: "Ada Lovelace",
  plugins: ["typeform"],
  category: "notifications",
};

describe("matchesDirectorySearch", () => {
  test("matches everything without a query or category", () => {
    expect(matchesDirectorySearch(item, {})).toBe(true);
  });

  test("ignores case, including letters outside ASCII", () => {
    expect(matchesDirectorySearch(item, { query: "DISCORD" })).toBe(true);
    expect(
      matchesDirectorySearch({ ...item, name: "Échéancier Ölçüm" }, { query: "échéancier ölçüm" }),
    ).toBe(true);
  });

  test("needs every word, across name, summary, creator and plugins", () => {
    expect(matchesDirectorySearch(item, { query: "discord typeform" })).toBe(true);
    expect(matchesDirectorySearch(item, { query: "lovelace form" })).toBe(true);
    expect(matchesDirectorySearch(item, { query: "discord slack" })).toBe(false);
  });

  test("filters by category", () => {
    expect(matchesDirectorySearch(item, { category: "notifications" })).toBe(true);
    expect(matchesDirectorySearch(item, { category: "marketing", query: "discord" })).toBe(false);
  });

  test("does not match a word split across two fields", () => {
    expect(matchesDirectorySearch(item, { query: "discordpost" })).toBe(false);
  });
});

describe("pluginIdsOf", () => {
  test("lists each plugin once", () => {
    const plugin = (id: string, slot: string) => ({ slot, plugin: id, type: "t", label: "l" });
    expect(
      pluginIdsOf({
        plugins: [plugin("discord", "a"), plugin("discord", "b"), plugin("slack", "c")],
      }),
    ).toEqual(["discord", "slack"]);
  });
});
