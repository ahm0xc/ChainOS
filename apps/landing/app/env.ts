import { defineEnv } from "hamur";

export default defineEnv({
  DOCS_URL: {
    public: true,
    static: true,
    default: "https://docs.chainos.run",
    description: "Origin of the docs site the docs links point to",
    schema: (raw) => {
      const url = new URL(String(raw));
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("must be an http or https URL");
      }
      return url.origin;
    },
  },
  UMAMI_WEBSITE_ID: {
    public: true,
    static: true,
    default: "",
    description: "Umami website id; pageviews are sent only when it is set",
  },
  UMAMI_SCRIPT_URL: {
    public: true,
    static: true,
    default: "",
    description: "URL of the Umami tracker script",
    schema: (raw) => {
      if (!raw) return "";
      const url = new URL(raw);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("must be an http or https URL");
      }
      return url.href;
    },
  },
});
