import { rewrite } from "@vercel/functions";

import { createLandingEnv } from "./env.ts";

export const config = { matcher: ["/docs", "/docs/:path*"] };

export default function middleware(request: Request) {
  const { DOCS_URL } = createLandingEnv(process.env);
  const { pathname, search } = new URL(request.url);
  return rewrite(new URL(pathname + search, DOCS_URL));
}
