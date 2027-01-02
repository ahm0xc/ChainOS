import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import type { QueryClient } from "@tanstack/react-query";
import { HeadContent, Scripts, createRootRouteWithContext } from "@tanstack/react-router";

import { Toaster } from "~/components/ui/toast";
import { TooltipProvider } from "~/components/ui/tooltip";
import { useSounds } from "~/hooks/use-sounds";
import { themeInitScript } from "~/hooks/use-theme";
import type { AppSessionCache } from "~/lib/auth/app-session";
import { sentinelAttribute, sentinelEnabled } from "~/lib/auth/sentinel";

import globalsCss from "../globals.css?url";

export const Route = createRootRouteWithContext<{
  appSession: AppSessionCache;
  queryClient: QueryClient;
}>()({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Chainos",
      },
    ],
    links: [
      {
        rel: "icon",
        type: "image/x-icon",
        href: "/favicon.ico",
      },
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: geistFont,
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: globalsCss,
      },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  useSounds();

  return (
    <html
      lang="en"
      className="dark"
      suppressHydrationWarning
      {...(sentinelEnabled() && { [sentinelAttribute]: "" })}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <HeadContent />
      </head>
      <body>
        <Toaster>
          <TooltipProvider>{children}</TooltipProvider>
        </Toaster>
        <Scripts />
      </body>
    </html>
  );
}
