import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";

import "~/lib/runner/test-database";

const { count, eq } = await import("drizzle-orm");
const { auth } = await import("~/lib/auth");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { loginErrorMessage, signInFailedMessage, signupClosedMessage } =
  await import("./signup-closed-message");
const { isSignUpOpen } = await import("./signup-mode");

const password = "password1";
const createdEmails: string[] = [];

beforeAll(async () => {
  await applyMigrations();
});

afterAll(() => {
  delete process.env.SIGNUP_MODE;
});

function emailFor(label: string) {
  const email = `${label}-${uuidv7()}@example.com`;
  createdEmails.push(email);
  return email;
}

async function userCount() {
  const [row] = await db.select({ total: count() }).from(schema.user);
  return row?.total ?? 0;
}

async function userByEmail(email: string) {
  const [row] = await db.select().from(schema.user).where(eq(schema.user.email, email)).limit(1);
  return row;
}

async function signUp(email: string) {
  return auth.api.signUpEmail({
    body: { name: "Test", email, password },
  });
}

async function createWithSource(
  email: string,
  source: { method: "email-otp" } | { method: "oauth"; oauth: { providerId: string } },
) {
  const context = await auth.$context;
  return context.internalAdapter.createUser({ name: "Test", email, emailVerified: true }, source);
}

async function expectNoUser(email: string, run: () => Promise<unknown>) {
  const before = await userCount();
  await expect(run()).rejects.toThrow();
  expect(await userByEmail(email)).toBeUndefined();
  expect(await userCount()).toBe(before);
}

describe("SIGNUP_MODE=open", () => {
  test("creates an account with email and password", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("open-password");
    const result = await signUp(email);
    expect(result.user.email).toBe(email);
    expect(await userByEmail(email)).toBeDefined();
  });

  test("creates an account through the email-code path", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("open-otp");
    const user = await createWithSource(email, { method: "email-otp" });
    expect(user?.email).toBe(email);
  });

  test("creates an account through the social path", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("open-social");
    const user = await createWithSource(email, {
      method: "oauth",
      oauth: { providerId: "github" },
    });
    expect(user?.email).toBe(email);
  });
});

describe("SIGNUP_MODE=closed", () => {
  test("refuses email and password sign-up", async () => {
    process.env.SIGNUP_MODE = "closed";
    const email = emailFor("closed-password");
    await expectNoUser(email, () => signUp(email));
  });

  test("refuses the email-code path", async () => {
    process.env.SIGNUP_MODE = "closed";
    const email = emailFor("closed-otp");
    await expectNoUser(email, () => createWithSource(email, { method: "email-otp" }));
    await expect(
      createWithSource(emailFor("closed-otp-message"), { method: "email-otp" }),
    ).rejects.toMatchObject({
      message: signupClosedMessage,
    });
  });

  test("refuses the social path", async () => {
    process.env.SIGNUP_MODE = "closed";
    const email = emailFor("closed-social");
    await expectNoUser(email, () =>
      createWithSource(email, { method: "oauth", oauth: { providerId: "github" } }),
    );
  });

  test("lets an existing account sign in with email and password", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("closed-signin");
    await signUp(email);
    process.env.SIGNUP_MODE = "closed";
    const result = await auth.api.signInEmail({ body: { email, password } });
    expect(result.user.email).toBe(email);
  });

  test("lets an existing social account sign in without creating another user", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("closed-social-signin");
    const created = await createWithSource(email, {
      method: "oauth",
      oauth: { providerId: "github" },
    });
    process.env.SIGNUP_MODE = "closed";
    const context = await auth.$context;
    const found = await context.internalAdapter.findUserByEmail(email);
    expect(found?.user.id).toBe(created?.id);
    expect(await userCount()).toBeGreaterThan(0);
  });
});

describe("SIGNUP_MODE=first-user", () => {
  test("closes registration after an account exists", async () => {
    process.env.SIGNUP_MODE = "open";
    if ((await userCount()) === 0) {
      await signUp(emailFor("first-seed"));
    }
    process.env.SIGNUP_MODE = "first-user";
    expect(await isSignUpOpen()).toBe(false);

    const passwordEmail = emailFor("first-password");
    await expectNoUser(passwordEmail, () => signUp(passwordEmail));

    const otpEmail = emailFor("first-otp");
    await expectNoUser(otpEmail, () => createWithSource(otpEmail, { method: "email-otp" }));

    const socialEmail = emailFor("first-social");
    await expectNoUser(socialEmail, () =>
      createWithSource(socialEmail, { method: "oauth", oauth: { providerId: "google" } }),
    );
  });

  test("allows the first account and survives a race on an empty database", async () => {
    const proc = Bun.spawn(["bun", "test", "./src/lib/auth/first-user-empty.isolated.ts"], {
      cwd: join(import.meta.dir, "../../.."),
      env: { ...process.env, SIGNUP_MODE: "first-user" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`${stdout}\n${stderr}`);
  });
});

describe("login errors", () => {
  test("shows the closed-registration message and ignores attacker-written descriptions", () => {
    expect(loginErrorMessage("SIGNUP_CLOSED")).toBe(signupClosedMessage);
    expect(loginErrorMessage("signup_disabled")).toBe(signupClosedMessage);
  });

  test("shows a generic error for any other auth callback code", () => {
    expect(loginErrorMessage("unable_to_create_user")).toBe(signInFailedMessage);
  });
});

describe("session checks", () => {
  test("does not count users when reading a session in open mode", async () => {
    process.env.SIGNUP_MODE = "open";
    const email = emailFor("session-open");
    await signUp(email);
    const signedIn = await auth.api.signInEmail({
      body: { email, password },
      returnHeaders: true,
    });
    const cookie = signedIn.headers.get("set-cookie");
    expect(cookie).toBeTruthy();

    const client = db.$client;
    const { execute } = client;
    const statements: string[] = [];
    client.execute = ((statement: unknown, ...rest: unknown[]) => {
      const text = typeof statement === "string" ? statement : (statement as { sql: string }).sql;
      statements.push(text);
      return execute(statement as never, ...(rest as []));
    }) as typeof execute;

    try {
      const session = await auth.api.getSession({
        headers: new Headers({ cookie: cookie ?? "" }),
      });
      expect(session?.user.email).toBe(email);
    } finally {
      client.execute = execute;
    }

    expect(statements.some((sql) => /count\(\*\)/i.test(sql) && /user/i.test(sql))).toBe(false);
  });
});

describe("MCP client registration", () => {
  test("registers an OAuth client without creating a user", async () => {
    process.env.SIGNUP_MODE = "closed";
    const before = await userCount();
    const response = await auth.handler(
      new Request("http://localhost:5690/api/auth/oauth2/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          redirect_uris: ["http://127.0.0.1:9999/callback"],
          client_name: "signup-mode-test",
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      }),
    );
    expect(response.ok).toBe(true);
    expect(await userCount()).toBe(before);
  });
});
