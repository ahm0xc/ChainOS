import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { youtubeEmbedUrlOf, youtubeIdOf } from "./youtube";

const id = fc.stringMatching(/^[\w-]{11}$/);
const link = fc
  .tuple(
    fc.constantFrom("", "www.", "m.", "music."),
    fc.constantFrom("watch?v=", "embed/", "shorts/", "live/", "v/"),
  )
  .map(([host, path]) => `https://${host}youtube.com/${path}`);

test("every way to link to a video gives the same video", () => {
  fc.assert(
    fc.property(id, fc.oneof(link, fc.constant("https://youtu.be/")), (video, prefix) => {
      expect(youtubeIdOf(` ${prefix}${video} `)).toBe(video);
    }),
  );
});

test("an embed only ever points at the YouTube player", () => {
  const anything = fc.oneof(
    fc.webUrl({ withQueryParameters: true }),
    fc.string(),
    fc.tuple(link, fc.string()).map((parts) => parts.join("")),
  );
  fc.assert(
    fc.property(anything, (url) => {
      const embed = youtubeEmbedUrlOf(url);
      if (embed !== null) {
        expect(embed).toMatch(
          /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}(\?start=\d+)?$/,
        );
      }
    }),
    { numRuns: 2000 },
  );
});
