export type TrackingConfig = {
  websiteId?: string | undefined;
  scriptUrl?: string | undefined;
  hostUrl?: string | undefined;
  allowLocal?: boolean | undefined;
  enabled?: boolean | undefined;
};

export type Pageview = {
  path?: string;
  title?: string;
  referrer?: string;
};

export type EventData = Record<string, string | number | boolean | null>;

export type TrackingEvent = {
  name: string;
  data?: EventData;
};

type Payload = Record<string, unknown>;

type Umami = {
  track: {
    (): void;
    (name: string, data?: EventData): void;
    (props: (payload: Payload) => Payload): void;
  };
};

declare global {
  interface Window {
    umami?: Umami;
  }
}

type Call = (umami: Umami) => void;

type Status = "idle" | "loading" | "ready" | "off";

const defaultScriptUrl = "https://cloud.umami.is/script.js";
const maxQueued = 50;
const queue: Call[] = [];

let status: Status = "idle";
let previousUrl: string | undefined;

function isLocal(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname.endsWith(".localhost") ||
    hostname.startsWith("127.") ||
    hostname === "0.0.0.0"
  );
}

function turnOff() {
  status = "off";
  queue.length = 0;
}

function flush() {
  const umami = window.umami;
  if (!umami) {
    turnOff();
    return;
  }
  status = "ready";
  for (const call of queue.splice(0)) call(umami);
}

function send(call: Call) {
  if (typeof window === "undefined" || status === "off") return;
  if (status === "ready" && window.umami) {
    call(window.umami);
    return;
  }
  if (queue.length < maxQueued) queue.push(call);
}

export function initTracking(config: TrackingConfig) {
  if (typeof window === "undefined" || status !== "idle") return;
  if (
    !config.websiteId ||
    config.enabled === false ||
    (!config.allowLocal && isLocal(window.location.hostname))
  ) {
    turnOff();
    return;
  }

  status = "loading";

  const script = document.createElement("script");
  script.defer = true;
  script.src = config.scriptUrl ?? defaultScriptUrl;
  script.dataset.websiteId = config.websiteId;
  script.dataset.autoTrack = "false";
  if (config.hostUrl) script.dataset.hostUrl = config.hostUrl;
  script.addEventListener("load", flush);
  script.addEventListener("error", turnOff);
  document.head.append(script);
}

export function trackPageview(pageview: Pageview = {}) {
  if (typeof window === "undefined") return;

  const path = pageview.path ?? window.location.pathname;
  const referrer = pageview.referrer ?? previousUrl;
  previousUrl = new URL(path, window.location.origin).href;

  send((umami) =>
    umami.track((payload) => ({
      ...payload,
      url: path,
      ...(pageview.title === undefined ? {} : { title: pageview.title }),
      ...(referrer === undefined ? {} : { referrer }),
    })),
  );
}

export function trackEvent(event: TrackingEvent) {
  send((umami) => umami.track(event.name, event.data));
}
