import { and, eq, ne } from "drizzle-orm";

import { auth, passwordSignInEnabled, signInMethods, socialProviders } from "~/lib/auth";
import {
  avatarUploadsEnabled,
  deleteAvatar,
  saveAvatar,
  uploadedAvatarUrlOf,
} from "~/lib/binary-data/avatar-files";
import { db } from "~/lib/db";
import { account, session, user } from "~/lib/db/auth-schema";

import type { ChangeEmailInput, ChangePasswordInput, SocialProvider } from "./schemas";

async function requireSession(headers: Headers) {
  const current = await auth.api.getSession({ headers });
  if (!current) throw new Error("You are signed out. Sign in again to continue.");
  return current;
}

function signInMethodsOf(userId: string) {
  return db
    .select({ id: account.id, providerId: account.providerId, password: account.password })
    .from(account)
    .where(eq(account.userId, userId));
}

export async function getAccount(headers: Headers) {
  const current = await requireSession(headers);
  const [image, methods, sessions] = await Promise.all([
    uploadedAvatarUrlOf(current.user),
    signInMethodsOf(current.user.id),
    db
      .select({
        id: session.id,
        userAgent: session.userAgent,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      })
      .from(session)
      .where(eq(session.userId, current.user.id)),
  ]);
  const now = Date.now();

  return {
    id: current.user.id,
    name: current.user.name,
    image,
    avatarUploads: avatarUploadsEnabled(),
    email: current.user.email,
    hasPassword:
      passwordSignInEnabled &&
      methods.some((method) => method.providerId === "credential" && method.password),
    passwordSignIn: passwordSignInEnabled,
    github: {
      available: socialProviders.github,
      linked: methods.some((method) => method.providerId === "github"),
    },
    google: {
      available: socialProviders.google,
      linked: methods.some((method) => method.providerId === "google"),
    },
    sessions: sessions
      .filter((entry) => entry.expiresAt.getTime() > now)
      .map((entry) => ({
        id: entry.id,
        userAgent: entry.userAgent,
        createdAt: entry.createdAt.getTime(),
        current: entry.id === current.session.id,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt - a.createdAt),
  };
}

export async function updateName(headers: Headers, name: string) {
  await auth.api.updateUser({ headers, body: { name } });
}

export async function uploadAvatar(headers: Headers, file: File) {
  const current = await requireSession(headers);
  const image = await saveAvatar(current.user.id, new Uint8Array(await file.arrayBuffer()));
  try {
    await auth.api.updateUser({ headers, body: { image } });
  } catch (error) {
    await deleteAvatar({ id: current.user.id, image }).catch(() => undefined);
    throw error;
  }
  await deleteAvatar(current.user).catch(() => undefined);
}

export async function removeAvatar(headers: Headers) {
  const current = await requireSession(headers);
  await auth.api.updateUser({ headers, body: { image: null } });
  await deleteAvatar(current.user).catch(() => undefined);
}

export async function changeEmail(headers: Headers, input: ChangeEmailInput) {
  const current = await requireSession(headers);
  if (signInMethods.emailOtp) {
    throw new Error("Confirm the new address with the code we email to it.");
  }
  if (input.email === current.user.email.toLowerCase()) return;

  const methods = await signInMethodsOf(current.user.id);
  if (methods.some((method) => method.providerId === "credential" && method.password)) {
    if (!input.password) throw new Error("Enter your password to change your email.");
    try {
      await auth.api.verifyPassword({ headers, body: { password: input.password } });
    } catch {
      throw new Error("That password isn’t right.");
    }
  }

  const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.email, input.email));
  if (taken) throw new Error("Another account already uses that email.");

  // This server sends no email, so the new address cannot be confirmed and is
  // stored as unverified.
  await db
    .update(user)
    .set({ email: input.email, emailVerified: false })
    .where(eq(user.id, current.user.id));
}

export async function changePassword(headers: Headers, input: ChangePasswordInput) {
  await auth.api.changePassword({ headers, body: input });
}

export async function setPassword(headers: Headers, newPassword: string) {
  await auth.api.setPassword({ headers, body: { newPassword } });
}

export async function disconnectSocial(headers: Headers, provider: SocialProvider) {
  const current = await requireSession(headers);
  const methods = await signInMethodsOf(current.user.id);
  const canStillSignIn =
    signInMethods.emailOtp ||
    methods.some((method) => method.providerId === "credential" && method.password) ||
    methods.some(
      (method) =>
        method.providerId !== provider &&
        method.providerId in socialProviders &&
        socialProviders[method.providerId as SocialProvider],
    );
  if (!canStillSignIn) {
    throw new Error(
      "Set a password first, or connect another sign-in method, or you would have no way to sign in.",
    );
  }
  await db
    .delete(account)
    .where(and(eq(account.userId, current.user.id), eq(account.providerId, provider)));
}

export async function revokeSession(headers: Headers, sessionId: string) {
  const current = await requireSession(headers);
  if (sessionId === current.session.id) {
    throw new Error("Use Sign out to end the session you are using now.");
  }
  await db
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, current.user.id)));
}

export async function revokeOtherSessions(headers: Headers) {
  const current = await requireSession(headers);
  await db
    .delete(session)
    .where(and(eq(session.userId, current.user.id), ne(session.id, current.session.id)));
}
