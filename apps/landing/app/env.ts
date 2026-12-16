import { defineEnv } from "hamur";

export default defineEnv({
  VITE_DOCS_URL: {
    public: true,
    static: true,
    default: "",
    description: "Origin of the docs site the docs links point to",
  },
  VITE_UMAMI_WEBSITE_ID: {
    public: true,
    static: true,
    default: "",
    description: "Umami website id; pageviews are sent only when it is set",
  },
  VITE_UMAMI_SCRIPT_URL: {
    public: true,
    static: true,
    default: "",
    description: "URL of the Umami tracker script",
  },
});
