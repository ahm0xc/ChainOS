import { defineEnv } from "hamur";

export default defineEnv({
  DOCS_URL: {
    public: true,
    static: true,
    default: "https://docs.chainos.run",
    description: "Origin of the docs site that /docs is proxied to",
    schema: (raw) => {
      const url = new URL(String(raw));
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("must be an http or https URL");
      }
      return url.origin;
    },
  },
});
