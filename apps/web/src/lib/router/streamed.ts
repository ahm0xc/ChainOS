import { use } from "react";

export type Streamed<T> = { streamed: Promise<T> };

type Settled<T> = Promise<T> & { status?: "fulfilled"; value?: T };

// A loader that waits for its data holds back the whole document, so the browser
// cannot start on the stylesheet and scripts until every query has finished. On the
// server the data is handed over still loading, which sends the page with its
// skeleton first and the data after it on the same response. In the browser the
// loader waits as before, so navigations and reloads keep the data they are showing.
// React reads status and value from a promise it is given, and marking them here
// lets a finished promise render at once without a flash of the skeleton.
export function streamed<T>(
  source: Promise<T> | (() => Promise<T>),
): Streamed<T> | Promise<Streamed<T>> {
  const promise = typeof source === "function" ? source() : source;
  if (import.meta.env.SSR) {
    promise.catch(() => undefined);
    return { streamed: promise };
  }
  return promise.then((value) => {
    const settled: Settled<T> = Promise.resolve(value);
    settled.status = "fulfilled";
    settled.value = value;
    return { streamed: settled };
  });
}

export function useStreamed<T>(data: Streamed<T>) {
  return use(data.streamed);
}
