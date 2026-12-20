import { parseCookies } from "better-auth/cookies";

import { auth, multiSessionLimit } from "~/lib/auth";
import { uploadedAvatarUrlOf } from "~/lib/binary-data/avatar-files";

export type DeviceAccount = { id: string; name: string; email: string; image: string | null };

export type DeviceAccounts = { others: DeviceAccount[]; canAdd: boolean };

function rememberedCount(headers: Headers) {
  const names = [...parseCookies(headers.get("cookie") ?? "").keys()];
  return names.filter((name) => name.includes("_multi-")).length;
}

export function canAddAccount(headers: Headers) {
  return multiSessionLimit !== undefined && rememberedCount(headers) < multiSessionLimit;
}

export async function listDeviceAccounts(
  headers: Headers,
  currentUserId: string,
): Promise<DeviceAccounts | null> {
  if (!multiSessionLimit) return null;
  const sessions = await auth.api.listDeviceSessions({ headers });
  return {
    others: await Promise.all(
      sessions
        .filter(({ user }) => user.id !== currentUserId)
        .map(async ({ user }) => ({
          id: user.id,
          name: user.name,
          email: user.email,
          image: await uploadedAvatarUrlOf(user),
        })),
    ),
    canAdd: canAddAccount(headers),
  };
}

export async function switchAccount(headers: Headers, userId: string) {
  if (!multiSessionLimit) throw new Error("Switching accounts is turned off on this server.");
  const sessions = await auth.api.listDeviceSessions({ headers });
  const target = sessions.find(({ user }) => user.id === userId);
  if (!target) throw new Error("That account is no longer signed in on this browser.");
  await auth.api.setActiveSession({ headers, body: { sessionToken: target.session.token } });
}

export async function signOutCurrentAccount(headers: Headers) {
  if (!multiSessionLimit) throw new Error("Switching accounts is turned off on this server.");
  const current = await auth.api.getSession({ headers });
  if (!current) return;
  const { token } = current.session;
  const sessions = await auth.api.listDeviceSessions({ headers });
  if (sessions.some(({ session }) => session.token === token)) {
    await auth.api.revokeDeviceSession({ headers, body: { sessionToken: token } });
    return;
  }
  // A session signed in past the limit has no device cookie, so the plugin
  // cannot revoke it and the next account has to be activated by hand.
  const next = sessions.find(({ user }) => user.id !== current.user.id);
  await auth.api.revokeSession({ headers, body: { token } });
  if (next) {
    await auth.api.setActiveSession({ headers, body: { sessionToken: next.session.token } });
  }
}
