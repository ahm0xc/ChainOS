import { defineServer } from "hamur/server";

import { rootRedirect } from "./root-redirect.ts";

export { sitemap, sitemapIndex } from "./sitemap.ts";

export default defineServer({
  middleware: [rootRedirect],
});
