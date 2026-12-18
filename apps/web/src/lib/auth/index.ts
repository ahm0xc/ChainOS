import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth/minimal";
import { emailOTP, jwt, lastLoginMethod, multiSession } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";

import { env } from "~/env";
import { db } from "~/lib/db";
import * as schema from "~/lib/db/auth-schema";
import { identityScopes, mcpScopes } from "~/lib/mcp/scopes";
import { ensureDefaultProject } from "~/lib/projects/default-project";

import { emailOtpEnabled, otpExpiresInSeconds, sendAuthCode } from "./email";

const github =
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
      }
    : undefined;

const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      }
    : undefined;

export const socialProviders = { github: Boolean(github), google: Boolean(google) };

export const signInMethods = { ...socialProviders, emailOtp: emailOtpEnabled };

export const passwordSignInEnabled = !emailOtpEnabled;

export const multiSessionLimit =
  env.MULTI_SESSION === "true" ? env.MULTI_SESSION_MAX_ACCOUNTS : undefined;

export const mcpResource = new URL("/mcp", env.BETTER_AUTH_URL).toString();

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  emailAndPassword: { enabled: passwordSignInEnabled },
  socialProviders: { ...(github && { github }), ...(google && { google }) },
  disabledPaths: ["/token"],
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await ensureDefaultProject(user.id);
        },
      },
    },
  },
  plugins: [
    lastLoginMethod({ storeInDatabase: true }),
    ...(emailOtpEnabled
      ? [
          emailOTP({
            otpLength: 6,
            expiresIn: otpExpiresInSeconds,
            sendVerificationOTP: sendAuthCode,
            changeEmail: { enabled: true },
          }),
        ]
      : []),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/login",
      consentPage: "/oauth/consent",
      resource: mcpResource,
      scopes: [...identityScopes, ...mcpScopes],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
      clientRegistrationDefaultScopes: ["offline_access", ...mcpScopes],
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ...(multiSessionLimit ? [multiSession({ maximumSessions: multiSessionLimit })] : []),
    tanstackStartCookies(),
  ],
});
