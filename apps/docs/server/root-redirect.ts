import { defineMiddleware, sendRedirect } from "hamur/server";

const base = "/docs";

export const rootRedirect = defineMiddleware(({ event }) => {
  const { pathname, search } = event.url;
  if (pathname === base || pathname.startsWith(`${base}/`) || pathname.startsWith("/_hamur/")) {
    return;
  }
  return sendRedirect(event, `${base}${pathname}${search}`);
});
