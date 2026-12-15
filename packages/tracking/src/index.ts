export type TrackingConfig = {
  endpoint?: string | undefined;
  scriptUrl?: string | undefined;
  allowLocal?: boolean | undefined;
  enabled?: boolean | undefined;
};

export type Pageview = {
  path?: string;
  title?: string;
  referrer?: string;
};

export type TrackingEvent = {
  name: string;
  title?: string;
};

type CountVars = {
  path?: string;
  title?: string;
  referrer?: string;
  event?: boolean;
};

type GoatCounter = {
  no_onload?: boolean;
  allow_local?: boolean;
  endpoint?: string;
  count?: (vars?: CountVars) => void;
};

declare global {
  interface Window {
    goatcounter?: GoatCounter;
  }
}

type Status = "idle" | "loading" | "ready" | "off";

const defaultScriptUrl = "https://gc.zgo.at/count.js";
const maxQueued = 50;
const queue: CountVars[] = [];

let status: Status = "idle";
let previousUrl: string | undefined;

function turnOff() {
  status = "off";
  queue.length = 0;
}

function flush() {
  status = "ready";
  for (const vars of queue.splice(0)) {
    window.goatcounter?.count?.(vars);
  }
}

function send(vars: CountVars) {
  if (typeof window === "undefined" || status === "off") return;
  if (status === "ready") {
    window.goatcounter?.count?.(vars);
    return;
  }
  if (queue.length < maxQueued) queue.push(vars);
}

export function initTracking(config: TrackingConfig) {
  if (typeof window === "undefined" || status !== "idle") return;
  if (!config.endpoint || config.enabled === false) {
    turnOff();
    return;
  }

  status = "loading";
  window.goatcounter = {
    ...window.goatcounter,
    no_onload: true,
    allow_local: config.allowLocal ?? false,
    endpoint: config.endpoint,
  };

  const script = document.createElement("script");
  script.async = true;
  script.src = config.scriptUrl ?? defaultScriptUrl;
  script.dataset.goatcounter = config.endpoint;
  script.addEventListener("load", flush);
  script.addEventListener("error", turnOff);
  document.head.append(script);
}

export function trackPageview(pageview: Pageview = {}) {
  if (typeof window === "undefined") return;

  const path = pageview.path ?? window.location.pathname;
  const referrer = pageview.referrer ?? previousUrl;
  previousUrl = new URL(path, window.location.origin).href;

  send({
    path,
    ...(pageview.title === undefined ? {} : { title: pageview.title }),
    ...(referrer === undefined ? {} : { referrer }),
  });
}

export function trackEvent(event: TrackingEvent) {
  send({ path: event.name, title: event.title ?? event.name, event: true });
}
