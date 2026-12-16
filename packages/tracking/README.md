# @repo/tracking

Privacy-friendly page and event tracking on top of [Umami](https://umami.is).

The package loads Umami's tracker script for you with automatic tracking turned off, queues anything you track before it has loaded, and counts client-side navigations itself so every pageview goes through one place. It is safe to import on the server: every function does nothing when there is no `window`.

## What it works with

| Entry point                      | Use it in                                         | Needs                                |
| -------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `@repo/tracking`                 | Any site: plain HTML, static sites, any framework | Nothing                              |
| `@repo/tracking/react`           | React apps                                        | `react` 19 or newer                  |
| `@repo/tracking/tanstack-router` | TanStack Router and TanStack Start apps           | `@tanstack/react-router` and `react` |

`react` and `@tanstack/react-router` are optional peer dependencies. You only need them for the entry points that use them.

## Installation

Add the package to the app that will use it:

```json
{
  "dependencies": {
    "@repo/tracking": "workspace:*"
  }
}
```

Then install:

```sh
bun install
```

The package ships TypeScript source, so the app's bundler compiles it. There is no build step.

You also need an Umami website ID. Add the site in Umami (Umami Cloud or your own instance) and copy the ID from its tracking code. On Umami Cloud the default script URL works as is; for a self-hosted Umami set `scriptUrl` to `https://<your-domain>/script.js`.

## Usage

### TanStack Router

Wrap the app in `TrackingProvider` and render `RouterPageviews` anywhere inside the router, for example in the root route. It counts the first page and every navigation after it.

```tsx
import { TrackingProvider } from "@repo/tracking/react";
import { RouterPageviews } from "@repo/tracking/tanstack-router";
import { Outlet, createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: () => (
    <TrackingProvider websiteId="94db1cb1-74f4-4a40-ad6c-962362670409">
      <RouterPageviews />
      <Outlet />
    </TrackingProvider>
  ),
});
```

If you would rather not render a component, call the hook from a component inside the router:

```tsx
import { useRouterPageviews } from "@repo/tracking/tanstack-router";

function RootLayout() {
  useRouterPageviews();
  return <Outlet />;
}
```

### TanStack Start

The setup is the same as TanStack Router. Put the provider and `RouterPageviews` in the root route's shell. Nothing runs during server rendering; the script loads and the first pageview is counted after hydration.

```tsx
import { TrackingProvider } from "@repo/tracking/react";
import { RouterPageviews } from "@repo/tracking/tanstack-router";
import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createRootRoute({
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <TrackingProvider websiteId={import.meta.env.VITE_UMAMI_WEBSITE_ID}>
          <RouterPageviews />
          {children}
        </TrackingProvider>
        <Scripts />
      </body>
    </html>
  );
}
```

### React without TanStack Router

Use `TrackingProvider` to start tracking and `usePageview` to count a page. `usePageview` counts once when the component mounts and again whenever the path you pass changes.

```tsx
import { TrackingProvider, usePageview } from "@repo/tracking/react";

function App() {
  return (
    <TrackingProvider websiteId="94db1cb1-74f4-4a40-ad6c-962362670409">
      <Page />
    </TrackingProvider>
  );
}

function Page() {
  usePageview();
  return <main>Hello</main>;
}
```

With another router, pass its current path so each navigation is counted:

```tsx
function Pageviews() {
  const { pathname } = useLocation();
  usePageview(pathname);
  return null;
}
```

### Any other site

Call the core functions from your client-side entry file.

```ts
import { initTracking, trackPageview } from "@repo/tracking";

initTracking({ websiteId: "94db1cb1-74f4-4a40-ad6c-962362670409" });
trackPageview();
```

On a site that swaps pages without a full reload, call `trackPageview()` again after each navigation.

### Tracking events

Events show up under Events in Umami. `name` identifies the event; `data` is optional event data made of string, number, boolean or null values.

```ts
import { trackEvent } from "@repo/tracking";

trackEvent({ name: "signup-clicked" });
trackEvent({ name: "download-installer", data: { platform: "linux", arch: "arm64" } });
```

In React you can import `trackEvent` directly as above, or get it from `useTracking`:

```tsx
import { useTracking } from "@repo/tracking/react";

function SignupButton() {
  const { trackEvent } = useTracking();

  return <button onClick={() => trackEvent({ name: "signup-clicked" })}>Sign up</button>;
}
```

## Options

`initTracking` and `TrackingProvider` take the same options.

| Option       | Type      | Default                            | What it does                                                                                     |
| ------------ | --------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| `websiteId`  | `string`  | none                               | Your Umami website ID. Tracking stays off when it is missing.                                    |
| `scriptUrl`  | `string`  | `https://cloud.umami.is/script.js` | Where to load the tracker from. Set it for a self-hosted Umami or to serve it from your domain.  |
| `hostUrl`    | `string`  | The origin of `scriptUrl`          | Where to send data, when it differs from where the script is loaded, for example behind a proxy. |
| `allowLocal` | `boolean` | `false`                            | Count visits on `localhost` and other local addresses. Useful when testing the setup.            |
| `enabled`    | `boolean` | `true`                             | Set to `false` to turn tracking off, for example outside production.                             |

Only the first `initTracking` call takes effect. Options are read once, so changing the provider's props later does not reconfigure tracking.

## API

### `@repo/tracking`

| Function                   | Description                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `initTracking(config)`     | Loads the Umami script and starts tracking. Does nothing on the server or when called a second time. |
| `trackPageview(pageview?)` | Counts a pageview. Takes optional `path`, `title` and `referrer`.                                    |
| `trackEvent(event)`        | Counts an event. Takes `name` and optional `data`.                                                   |

`trackPageview` fields:

| Field      | Default                                                 | Description                            |
| ---------- | ------------------------------------------------------- | -------------------------------------- |
| `path`     | `window.location.pathname`                              | The path to count the view against.    |
| `title`    | The document title                                      | The page title shown in the dashboard. |
| `referrer` | The previously tracked page, else the document referrer | Where the visitor came from.           |

### `@repo/tracking/react`

| Export               | Description                                                                        |
| -------------------- | ---------------------------------------------------------------------------------- |
| `TrackingProvider`   | Starts tracking when it mounts. Takes the options above as props, plus `children`. |
| `useTracking()`      | Returns `{ trackPageview, trackEvent }`.                                           |
| `usePageview(path?)` | Counts a pageview on mount and whenever `path` changes.                            |

### `@repo/tracking/tanstack-router`

| Export                 | Description                                                                    |
| ---------------------- | ------------------------------------------------------------------------------ |
| `useRouterPageviews()` | Counts the current page and every later navigation. Call it inside the router. |
| `RouterPageviews`      | A component that calls `useRouterPageviews` and renders nothing.               |

## Behaviour

- **Off without a website ID.** With no `websiteId`, or with `enabled: false`, no script is loaded and every call does nothing. You can leave the tracking code in place and control it with one environment variable.
- **Query strings are not sent.** Pageviews use the pathname only, so tokens and other values in the URL stay out of your analytics. Pass `path` yourself if you want the query string counted.
- **Early calls are queued.** Up to 50 pageviews and events tracked before the Umami script has loaded are sent once it is ready. If the script fails to load, for example because of an ad blocker, they are dropped and later calls do nothing.
- **Local visits are skipped.** On `localhost` and loopback addresses the script is not loaded unless `allowLocal` is set.
- **Navigations carry a referrer.** The first pageview uses the browser's referrer. Later ones send the previously tracked page, the way a site with full page loads would.
- **Repeat navigations are not double counted.** `useRouterPageviews` skips a navigation that resolves to the path it just counted, so search-param changes on the same page count once.

## Customising

**Turn tracking off outside production**

```tsx
<TrackingProvider websiteId={websiteId} enabled={import.meta.env.PROD}>
```

**Serve the script from your own domain**

```ts
initTracking({
  websiteId,
  scriptUrl: "https://stats.example.com/script.js",
});
```

**Test locally**

```ts
initTracking({ websiteId, allowLocal: true });
```

**Count a custom path or title**

```ts
trackPageview({ path: "/pricing?plan=team", title: "Pricing: Team" });
```

**Let visitors opt out**

Keep the choice wherever you store preferences and pass it to `enabled`:

```tsx
<TrackingProvider websiteId={websiteId} enabled={!hasOptedOut}>
```

`enabled` is read when tracking starts, so a change takes effect on the next page load.
