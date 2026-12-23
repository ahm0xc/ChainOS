import { defineEnv } from "hamur";

function url(raw: string | undefined) {
  if (!raw) return "";
  return new URL(raw).href.replace(/\/$/, "");
}

export default defineEnv({
  VITE_DOCS_URL: {
    public: true,
    static: true,
    schema: url,
    default: "https://docs.chainos.run",
  },
  VITE_UMAMI_WEBSITE_ID: { public: true, static: true, default: "" },
  VITE_UMAMI_SCRIPT_URL: { public: true, static: true, schema: url, default: "" },
});
