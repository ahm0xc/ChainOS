export const HOVER_PRELOAD_DWELL_MS = 70;
export const PRELOAD_REACTIVATE_MS = 30_000;

type PreloadIntentOptions = {
  preload: () => void;
  dwellMs?: number;
  reactivateAfterMs?: number;
  now?: () => number;
};

export function createPreloadIntent({
  preload,
  dwellMs = HOVER_PRELOAD_DWELL_MS,
  reactivateAfterMs = PRELOAD_REACTIVATE_MS,
  now = Date.now,
}: PreloadIntentOptions) {
  let dwellTimer: ReturnType<typeof setTimeout> | undefined;
  let preloadedAt: number | undefined;

  function cancel() {
    clearTimeout(dwellTimer);
    dwellTimer = undefined;
  }

  function preloadNow() {
    cancel();
    const time = now();
    if (preloadedAt !== undefined && time - preloadedAt < reactivateAfterMs) return;
    preloadedAt = time;
    preload();
  }

  function pointerEnter() {
    if (dwellTimer !== undefined) return;
    dwellTimer = setTimeout(preloadNow, dwellMs);
  }

  return {
    pointerEnter,
    pointerLeave: cancel,
    focus: preloadNow,
    touchStart: preloadNow,
    dispose: cancel,
  };
}

export type PreloadIntent = ReturnType<typeof createPreloadIntent>;
