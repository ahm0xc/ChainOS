import { defineCollection, defineContentConfig, defineTransformer } from "@hamur/content";

import { renderCodeBlocks } from "./src/lib/code-blocks.ts";
import { smartQuotes } from "./src/lib/smart-quotes.ts";

export default defineContentConfig({
  collections: {
    docs: defineCollection({ type: "page", source: "**/*.md" }),
  },
  transformers: [
    defineTransformer({ name: "smart-quotes", extensions: [".md"], transform: smartQuotes }),
    defineTransformer({ name: "code-blocks", extensions: [".md"], transform: renderCodeBlocks }),
  ],
});
