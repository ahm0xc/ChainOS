import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { dash, sentinel } from "@better-auth/infra";
import { mcp } from "@better-auth/mcp";
import { checkout, polar, portal, webhooks } from "@polar-sh/better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { admin, emailOTP, jwt, lastLoginMethod, multiSession } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";

import { env } from "~/env";
import { billingEnabled, billingProducts } from "~/lib/billing/config";
import { polarClient } from "~/lib/billing/polar";
import { syncPlanFromPolar } from "~/lib/billing/service";
import { db } from "~/lib/db";
import * as schema from "~/lib/db/auth-schema";
import { identityScopes, mcpScopes } from "~/lib/mcp/scopes";
import { ensureDefaultProject } from "~/lib/projects/default-project";

import { emailOtpEnabled, otpExpiresInSeconds, sendAuthCode } from "./email";
import {
  assertSignUpAllowed,
  isSignUpOpen,
  methodSignUpDisabled,
  refreshSignupState,
  rejectExtraFirstUser,
  shouldSendSignInCode,
} from "./signup-mode";

const github =
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        get disableSignUp() {
          return methodSignUpDisabled();
        },
      }
    : undefined;

const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        get disableSignUp() {
          return methodSignUpDisabled();
        },
      }
    : undefined;

export const socialProviders = { github: Boolean(github), google: Boolean(google) };

export const signInMethods = { ...socialProviders, emailOtp: emailOtpEnabled };

export async function signUpState() {
  return { signUpOpen: await isSignUpOpen() };
}

export const passwordSignInEnabled = !emailOtpEnabled;

export const multiSessionLimit =
  env.MULTI_SESSION === "true" ? env.MULTI_SESSION_MAX_ACCOUNTS : undefined;

export const mcpResource = new URL("/mcp", env.BETTER_AUTH_URL).toString();

function appUrl(path: string) {
  return new URL(path, env.BETTER_AUTH_URL).toString();
}

const billingPlugins =
  billingEnabled && polarClient && env.INTERNAL_POLAR_WEBHOOK_SECRET
    ? [
        polar({
          client: polarClient,
          createCustomerOnSignUp: true,
          use: [
            checkout({
              products: billingProducts.map(({ productId, slug }) => ({ productId, slug })),
              successUrl: appUrl("/paywall/success?checkout_id={CHECKOUT_ID}"),
              returnUrl: appUrl("/paywall"),
              authenticatedUsersOnly: true,
            }),
            portal({ returnUrl: appUrl("/settings/billing") }),
            webhooks({
              secret: env.INTERNAL_POLAR_WEBHOOK_SECRET,
              onCustomerStateChanged: async (payload) => {
                if (payload.data.external_id) await syncPlanFromPolar(payload.data.external_id);
              },
            }),
          ],
        }),
      ]
    : [];

export const adminPluginEnabled = Boolean(env.BETTER_AUTH_API_KEY);

const infraPlugins = env.BETTER_AUTH_API_KEY
  ? [
      admin(),
      dash({ apiKey: env.BETTER_AUTH_API_KEY }),
      sentinel({
        apiKey: env.BETTER_AUTH_API_KEY,
        security: {
          credentialStuffing: { enabled: true, action: "challenge" },
          velocity: { enabled: true, action: "challenge" },
          botBlocking: { action: "challenge" },
          suspiciousIpBlocking: { action: "challenge" },
          impossibleTravel: { enabled: true, action: "log" },
          compromisedPassword: { enabled: true, action: "log" },
          emailValidation: { enabled: true, strictness: "medium", action: "log" },
          // Normalizing would rewrite the address on sign-in, so accounts already stored with dots or a plus tag could no longer be found.
          emailNormalization: { enabled: false },
        },
      }),
    ]
  : [];

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  emailAndPassword: {
    enabled: passwordSignInEnabled,
    get disableSignUp() {
      return methodSignUpDisabled();
    },
  },
  // Every server function checks the session, so a page that calls four of them
  // read it from the database four times. The signed cookie answers for a minute
  // instead. A session revoked elsewhere stays usable for up to that long.
  session: { cookieCache: { enabled: true, maxAge: 60 } },
  socialProviders: { ...(github && { github }), ...(google && { google }) },
  disabledPaths: ["/token"],
  onAPIError: { errorURL: appUrl("/login") },
  hooks: {
    before: createAuthMiddleware(async () => {
      await refreshSignupState();
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async () => {
          await assertSignUpAllowed();
        },
        after: async (user) => {
          await rejectExtraFirstUser(user.id);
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
            sendVerificationOTP: async (data) => {
              if (data.type === "sign-in" && !(await shouldSendSignInCode(data.email))) return;
              await sendAuthCode(data);
            },
            changeEmail: { enabled: true },
            get disableSignUp() {
              return methodSignUpDisabled();
            },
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
    ...billingPlugins,
    ...infraPlugins,
    tanstackStartCookies(),
  ],
});
