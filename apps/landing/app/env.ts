import { defineEnv } from "hamur";
import { z } from "zod";

const unsetWhenEmpty = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);

export default defineEnv({
  VITE_DOCS_URL: {
    public: true,
    static: true,
    schema: unsetWhenEmpty(z.url().default("https://docs.chainos.run")),
    description: "Origin of the docs site the docs links point to",
  },
  VITE_UMAMI_WEBSITE_ID: {
    public: true,
    static: true,
    schema: unsetWhenEmpty(z.string().default("")),
    description: "Umami website id; pageviews are sent only when it is set",
  },
  VITE_UMAMI_SCRIPT_URL: {
    public: true,
    static: true,
    schema: unsetWhenEmpty(z.url().default("")),
    description: "URL of the Umami tracker script",
  },
});
