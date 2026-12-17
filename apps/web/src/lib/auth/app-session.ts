import { getAppSession } from "~/lib/auth/functions";

export type AppSession = NonNullable<Awaited<ReturnType<typeof getAppSession>>>;

type LoadCause = "enter" | "stay" | "preload";

const refreshAfterMs = 30_000;

// The session lookup runs before every navigation and reads the database, so a
// remote database made each click wait on it. Navigations inside the app reuse
// the last session and refresh it in the background instead. Server functions
// still check the session themselves, so this only decides what the UI shows.
export function createAppSessionCache() {
  const cached: { session?: AppSession; checkedAt: number; onAccountChange?: () => void } = {
    checkedAt: 0,
  };

  async function refresh() {
    cached.checkedAt = Date.now();
    const session = await getAppSession();
    cached.session = session ?? undefined;
    return session;
  }

  return {
    load(cause: LoadCause) {
      const { session } = cached;
      if (!session || cause === "enter") return refresh();
      if (Date.now() - cached.checkedAt > refreshAfterMs) {
        void refresh()
          .then((next) => {
            if (next?.user.id !== session.user.id) cached.onAccountChange?.();
          })
          .catch(() => undefined);
      }
      return session;
    },
    refresh,
    onAccountChange(listener: () => void) {
      cached.onAccountChange = listener;
    },
    dehydrate: () => cached.session,
    hydrate(session: AppSession | undefined) {
      cached.session = session;
      cached.checkedAt = Date.now();
    },
  };
}

export type AppSessionCache = ReturnType<typeof createAppSessionCache>;
