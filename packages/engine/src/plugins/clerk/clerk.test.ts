import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { rejectionOf, signatureOf, signingKeyOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = { secretKey: "sk_test_abc" };

const authorization = { Authorization: "Bearer sk_test_abc" };

const base = "https://api.clerk.com/v1";

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
  written: Record<string, JsonValue> = config,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    node: { config: written },
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

const clerkUser = {
  object: "user",
  id: "user_1",
  first_name: "Ada",
  last_name: null,
  primary_email_address_id: "idn_2",
  primary_phone_number_id: null,
  email_addresses: [
    { object: "email_address", id: "idn_1", email_address: "old@b.co" },
    { object: "email_address", id: "idn_2", email_address: "ada@b.co" },
  ],
  phone_numbers: [],
  public_metadata: { plan_name: "pro", trial_ends_at: 5 },
  created_at: 1_700_000_000_000,
  last_sign_in_at: null,
};

const shapedUser = {
  id: "user_1",
  firstName: "Ada",
  lastName: null,
  primaryEmailAddressId: "idn_2",
  primaryPhoneNumberId: null,
  emailAddresses: [
    { id: "idn_1", emailAddress: "old@b.co" },
    { id: "idn_2", emailAddress: "ada@b.co" },
  ],
  phoneNumbers: [],
  publicMetadata: { plan_name: "pro", trial_ends_at: 5 },
  createdAt: "2023-11-14T22:13:20.000Z",
  lastSignInAt: null,
  email: "ada@b.co",
  phone: null,
};

describe("clerk plugin", () => {
  test("is registered with its host, installs and nodes", () => {
    const plugin = plugins.find((item) => item.id === "clerk");
    expect(plugin?.hosts).toEqual(["api.clerk.com"]);
    expect(installOf("clerk", "api_key")).not.toBeNull();
    expect(installOf("clerk", "webhook")).not.toBeNull();
    expect(nodeOf("clerk.event")?.isTrigger).toBe(true);
    expect(nodeOf("clerk.event")?.install?.name).toBe("webhook");
    expect(nodeOf("clerk.get_user")?.install?.name).toBe("api_key");
  });

  test("the install test checks the key and names the instance kind", async () => {
    const { http, requests } = fakeHttp([{ body: { total_count: 1 } }, { body: {} }]);
    const test = installOf("clerk", "api_key")?.test;
    expect(await test?.({ values: install, http, net: noNet })).toBe(
      "Connected to a development instance with 1 user.",
    );
    expect(await test?.({ values: { secretKey: "Bearer sk_live_abc" }, http, net: noNet })).toBe(
      "Connected to a production instance with 0 users.",
    );
    expect(requests[0]).toEqual({
      url: `${base}/users/count`,
      headers: authorization,
      failOnErrorStatus: false,
    });
    expect(requests[1]?.headers).toEqual({ Authorization: "Bearer sk_live_abc" });
  });

  test("get user encodes the id, keeps metadata as saved and lifts the primary email", async () => {
    const { output, requests } = await runAction("clerk.get_user", { userId: "user/1" }, [
      { body: clerkUser },
    ]);
    expect(requests[0]?.url).toBe(`${base}/users/user%2F1`);
    expect(output).toEqual(shapedUser);
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("clerk.get_user", { userId: "user_1" }, [{ status, body }]);
    await expect(run(401)).rejects.toThrow("did not accept the secret key");
    await expect(run(404)).rejects.toThrow("could not find that user");
    await expect(
      run(403, { errors: [{ message: "Off", long_message: "Organizations are disabled." }] }),
    ).rejects.toThrow("Organizations are disabled.");
    await expect(run(422, { errors: [{ message: "Bad id" }] })).rejects.toThrow(
      "Bad id (status 422)",
    );
    await expect(run(500)).rejects.toThrow("status 500");
    await expect(runAction("clerk.get_user", { userId: "u" }, [], {})).rejects.toThrow(
      "no secret key",
    );
  });

  test("a rate limit is retried once when the wait is short", async () => {
    const { output, requests } = await runAction("clerk.get_user", { userId: "user_1" }, [
      { status: 429, headers: { "retry-after": "0" } },
      { body: { id: "user_1" } },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.id).toBe("user_1");
    await expect(
      runAction("clerk.get_user", { userId: "user_1" }, [
        { status: 429, headers: { "retry-after": "60" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("find users sends the filters and asks for one row past the limit", async () => {
    const { output, requests } = await runAction(
      "clerk.find_users",
      { email: " ada@b.co ", externalId: "42", order: "last_active", limit: "2" },
      [{ body: [{ id: "a" }, { id: "b" }, { id: "c" }] }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(`${base}/users`);
    expect(requests[0]?.query).toEqual({
      email_address: "ada@b.co",
      external_id: "42",
      order_by: "-last_active_at",
      limit: "3",
      offset: "0",
    });
    expect(output).toEqual({ count: 2, hasMore: true, items: [{ id: "a" }, { id: "b" }] });
    await expect(runAction("clerk.find_users", { limit: "0" })).rejects.toThrow(
      "Most results must be a whole number",
    );
  });

  test("lookups refuse a filter that resolved to nothing", async () => {
    const written = { email: "{{ trigger.body.email }}", search: "{{ trigger.body.name }}" };
    for (const type of ["clerk.find_users", "clerk.count_users"]) {
      await expect(
        runAction(type, { email: "", search: "ada" }, [], install, written),
      ).rejects.toThrow("Email address came out empty");
    }
    await expect(
      runAction("clerk.list_organizations", { search: "" }, [], install, written),
    ).rejects.toThrow("Search came out empty");
    const { requests } = await runAction("clerk.find_users", {}, [{ body: [] }]);
    expect(requests).toHaveLength(1);
  });

  test("lists follow offsets across pages and read the data wrapper", async () => {
    const page = Array.from({ length: 500 }, (_, index) => ({ id: `org_${index}` }));
    const { output, requests } = await runAction("clerk.list_organizations", { limit: "600" }, [
      { body: { data: page, total_count: 520 } },
      { body: { data: page.slice(0, 20), total_count: 520 } },
    ]);
    expect(requests.map((request) => request.query)).toEqual([
      { include_members_count: "true", limit: "500", offset: "0" },
      { include_members_count: "true", limit: "101", offset: "500" },
    ]);
    expect(output.count).toBe(520);
    expect(output.hasMore).toBe(false);
  });

  test("count users returns the total", async () => {
    const { output, requests } = await runAction("clerk.count_users", { search: "ada" }, [
      { body: { object: "total_count", total_count: 7 } },
    ]);
    expect(requests[0]?.url).toBe(`${base}/users/count`);
    expect(requests[0]?.query).toEqual({ query: "ada" });
    expect(output).toEqual({ count: 7 });
  });

  test("create user skips the password requirement when no password is given", async () => {
    const { requests } = await runAction(
      "clerk.create_user",
      { email: "ada@b.co", firstName: "Ada", publicMetadata: '{ "plan": "pro" }' },
      [{ body: clerkUser }],
    );
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url).toBe(`${base}/users`);
    expect(requests[0]?.json).toEqual({
      email_address: ["ada@b.co"],
      first_name: "Ada",
      skip_password_requirement: true,
      public_metadata: { plan: "pro" },
    });
    const withPassword = await runAction("clerk.create_user", {
      email: "ada@b.co",
      password: "s3cret-long",
    });
    expect(withPassword.requests[0]?.json).toEqual({
      email_address: ["ada@b.co"],
      password: "s3cret-long",
    });
    await expect(runAction("clerk.create_user", { email: "not-an-email" })).rejects.toThrow(
      "is not an email address",
    );
  });

  test("update user sends only the filled fields and needs at least one", async () => {
    const { requests } = await runAction("clerk.update_user", {
      userId: "user_1",
      lastName: "Lovelace",
    });
    expect(requests[0]?.method).toBe("PATCH");
    expect(requests[0]?.url).toBe(`${base}/users/user_1`);
    expect(requests[0]?.json).toEqual({ last_name: "Lovelace" });
    await expect(runAction("clerk.update_user", { userId: "user_1" })).rejects.toThrow(
      "at least one field",
    );
  });

  test("update user metadata accepts JSON text or an object and rejects anything else", async () => {
    const { requests } = await runAction("clerk.update_user_metadata", {
      userId: "user_1",
      publicMetadata: '{"plan":"pro","old":null}',
      privateMetadata: { stripeId: "cus_1" },
    });
    expect(requests[0]?.url).toBe(`${base}/users/user_1/metadata`);
    expect(requests[0]?.json).toEqual({
      public_metadata: { plan: "pro", old: null },
      private_metadata: { stripeId: "cus_1" },
    });
    const run = (publicMetadata: JsonValue) =>
      runAction("clerk.update_user_metadata", { userId: "user_1", publicMetadata });
    await expect(run("{ plan: pro }")).rejects.toThrow("Public metadata is not valid JSON");
    await expect(run("[1]")).rejects.toThrow("must be a JSON object");
    await expect(run("")).rejects.toThrow("at least one field");
  });

  test("ban or lock user calls the endpoint of the chosen change", async () => {
    for (const change of ["ban", "unban", "lock", "unlock"]) {
      const { requests } = await runAction("clerk.set_user_access", { userId: "user_1", change });
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url).toBe(`${base}/users/user_1/${change}`);
    }
  });

  test("sessions are listed for a user and revoked by id", async () => {
    const listed = await runAction(
      "clerk.list_sessions",
      { userId: "user_1", status: "active", limit: "5" },
      [{ body: [{ object: "session", id: "sess_1", expire_at: 1_700_000_000_000 }] }],
    );
    expect(listed.requests[0]?.query).toEqual({
      user_id: "user_1",
      status: "active",
      limit: "6",
      offset: "0",
    });
    expect(listed.output.items).toEqual([{ id: "sess_1", expireAt: "2023-11-14T22:13:20.000Z" }]);
    const revoked = await runAction("clerk.revoke_session", { sessionId: "sess_1" });
    expect(revoked.requests[0]?.url).toBe(`${base}/sessions/sess_1/revoke`);
    expect(revoked.requests[0]?.method).toBe("POST");
  });

  test("organizations are created, read and updated", async () => {
    const created = await runAction("clerk.create_organization", {
      name: "Acme",
      createdBy: "user_1",
    });
    expect(created.requests[0]?.json).toEqual({ name: "Acme", created_by: "user_1" });
    const read = await runAction("clerk.get_organization", { organizationId: "acme" });
    expect(read.requests[0]?.url).toBe(`${base}/organizations/acme`);
    expect(read.requests[0]?.query).toEqual({ include_members_count: "true" });
    const updated = await runAction("clerk.update_organization", {
      organizationId: "org_1",
      slug: "acme-inc",
    });
    expect(updated.requests[0]?.json).toEqual({ slug: "acme-inc" });
    const metadata = await runAction("clerk.update_organization_metadata", {
      organizationId: "org_1",
      privateMetadata: '{"plan":"team"}',
    });
    expect(metadata.requests[0]?.url).toBe(`${base}/organizations/org_1/metadata`);
    expect(metadata.requests[0]?.json).toEqual({ private_metadata: { plan: "team" } });
  });

  test("members are listed, added, changed and removed", async () => {
    const listed = await runAction("clerk.list_members", { organizationId: "org_1" }, [
      {
        body: {
          data: [{ id: "orgmem_1", role: "org:admin", public_user_data: { user_id: "user_1" } }],
          total_count: 1,
        },
      },
    ]);
    expect(listed.requests[0]?.url).toBe(`${base}/organizations/org_1/memberships`);
    expect(listed.output.items).toEqual([
      { id: "orgmem_1", role: "org:admin", publicUserData: { userId: "user_1" } },
    ]);
    const mine = await runAction("clerk.list_user_organizations", { userId: "user_1" });
    expect(mine.requests[0]?.url).toBe(`${base}/users/user_1/organization_memberships`);
    const added = await runAction("clerk.add_member", {
      organizationId: "org_1",
      userId: "user_2",
    });
    expect(added.requests[0]?.json).toEqual({ user_id: "user_2", role: "org:member" });
    const changed = await runAction("clerk.change_member_role", {
      organizationId: "org_1",
      userId: "user_2",
      role: "org:admin",
    });
    expect(changed.requests[0]?.method).toBe("PATCH");
    expect(changed.requests[0]?.url).toBe(`${base}/organizations/org_1/memberships/user_2`);
    expect(changed.requests[0]?.json).toEqual({ role: "org:admin" });
    const removed = await runAction("clerk.remove_member", {
      organizationId: "org_1",
      userId: "user_2",
    });
    expect(removed.requests[0]?.method).toBe("DELETE");
    expect(removed.requests[0]?.url).toBe(`${base}/organizations/org_1/memberships/user_2`);
  });

  test("invitations are sent, listed and revoked", async () => {
    const sent = await runAction("clerk.invite_user", {
      email: "new@b.co",
      notify: "no",
      expiresInDays: "7",
    });
    expect(sent.requests[0]?.url).toBe(`${base}/invitations`);
    expect(sent.requests[0]?.json).toEqual({
      email_address: "new@b.co",
      notify: false,
      expires_in_days: 7,
    });
    await expect(
      runAction("clerk.invite_user", { email: "new@b.co", expiresInDays: "0" }),
    ).rejects.toThrow("Days until it expires");
    const listed = await runAction("clerk.list_invitations", { status: "pending", limit: "1" });
    expect(listed.requests[0]?.query).toEqual({ status: "pending", limit: "2", offset: "0" });
    const revoked = await runAction("clerk.revoke_invitation", { invitationId: "inv_1" });
    expect(revoked.requests[0]?.url).toBe(`${base}/invitations/inv_1/revoke`);
    const toOrganization = await runAction("clerk.invite_to_organization", {
      organizationId: "org_1",
      email: "new@b.co",
      inviterUserId: "user_1",
    });
    expect(toOrganization.requests[0]?.url).toBe(`${base}/organizations/org_1/invitations`);
    expect(toOrganization.requests[0]?.json).toEqual({
      email_address: "new@b.co",
      role: "org:member",
      inviter_user_id: "user_1",
    });
    const revokedOrganization = await runAction("clerk.revoke_organization_invitation", {
      organizationId: "org_1",
      invitationId: "orginv_1",
    });
    expect(revokedOrganization.requests[0]?.url).toBe(
      `${base}/organizations/org_1/invitations/orginv_1/revoke`,
    );
  });

  test("nodes are not valid until their required fields are filled", () => {
    const validate = (type: string, config: Record<string, JsonValue>) =>
      nodeOf(type)?.validate(config);
    expect(validate("clerk.get_user", { userId: " " })).toBe("Enter a user ID.");
    expect(validate("clerk.get_user", { userId: "user_1" })).toBeNull();
    expect(validate("clerk.add_member", { organizationId: "org_1", userId: "" })).toBe(
      "Enter a user ID.",
    );
    expect(validate("clerk.event", { events: "custom", customEvents: "" })).toBe(
      "Enter at least one event type.",
    );
  });
});

describe("clerk webhook", () => {
  const webhookInstall: InstallValues = { signingSecret: `whsec_${btoa("secret-signing-key")}` };

  const event = {
    object: "event",
    type: "user.created",
    timestamp: 1_700_000_000_000,
    instance_id: "ins_1",
    data: clerkUser,
  };

  async function signedRequest(body: JsonValue, secret = webhookInstall, ageSeconds = 0) {
    const text = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000) - ageSeconds);
    const signature = await signatureOf(signingKeyOf(secret), `msg_1.${timestamp}.${text}`);
    return {
      method: "POST",
      headers: {
        "svix-id": "msg_1",
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      query: {},
      body,
      text,
    };
  }

  function parse(
    request: Awaited<ReturnType<typeof signedRequest>>,
    config: Record<string, JsonValue> = {},
  ) {
    const definition = nodeOf("clerk.event");
    const webhook = definition?.trigger?.webhook;
    if (!definition || !webhook) throw new Error("The trigger is not registered.");
    return webhook.parse({
      request,
      config: definition.config.parse(config),
      installed: webhookInstall,
      state: null,
    });
  }

  test("an unusable signing secret is not told apart from a wrong signature", async () => {
    const request = await signedRequest(event);
    const wrong = await rejectionOf(
      { ...request, headers: { ...request.headers, "svix-signature": "v1,nope" } },
      webhookInstall,
    );
    expect(await rejectionOf(request, {})).toBe(wrong);
    expect(await rejectionOf(request, { signingSecret: "whsec_%%%" })).toBe(wrong);
  });

  test("verifies the signature of the Svix reference example", async () => {
    const request = {
      headers: {
        "svix-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
        "svix-timestamp": "1614265330",
        "svix-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
      },
      text: '{"test": 2432232314}',
    };
    const values = { signingSecret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw" };
    expect(await rejectionOf(request, values, 1_614_265_330_000)).toBeNull();
    expect(await rejectionOf({ ...request, text: '{"test": 1}' }, values, 1_614_265_330_000)).toBe(
      "The signature does not match the signing secret of this workflow.",
    );
    expect(await rejectionOf(request, values)).toBe(
      "The request timestamp is too far from the current time.",
    );
  });

  test("accepts a signed event and shapes it", async () => {
    const result = await parse(await signedRequest(event));
    expect(result).toEqual({
      payload: {
        type: "user.created",
        id: "msg_1",
        eventAt: "2023-11-14T22:13:20.000Z",
        instanceId: "ins_1",
        data: shapedUser,
        event,
      },
    });
  });

  test("accepts any of several signatures, as during a secret rotation", async () => {
    const request = await signedRequest(event);
    request.headers["svix-signature"] = `v1,b2xk v2,ignored ${request.headers["svix-signature"]}`;
    expect(await parse(request)).toHaveProperty("payload");
  });

  test("rejects requests that are unsigned, tampered with, stale or signed with another secret", async () => {
    const unsigned = await signedRequest(event);
    unsigned.headers["svix-signature"] = "";
    const tampered = await signedRequest(event);
    tampered.text = tampered.text.replace("user_1", "user_2");
    const stale = await signedRequest(event, webhookInstall, 600);
    const other = await signedRequest(event, { signingSecret: `whsec_${btoa("other-key")}` });
    for (const request of [unsigned, tampered, stale, other]) {
      expect(await parse(request)).toMatchObject({ response: { status: 401 } });
    }
  });

  test("events outside the chosen list are acknowledged without a run", async () => {
    const request = await signedRequest(event);
    expect(await parse(request, { events: "sessions" })).toEqual({
      response: { status: 200, headers: {}, body: { skipped: true } },
    });
    expect(await parse(request, { events: "users" })).toHaveProperty("payload");
    expect(
      await parse(request, { events: "custom", customEvents: "session.*\nuser.created" }),
    ).toHaveProperty("payload");
    expect(await parse(request, { events: "custom", customEvents: "user.deleted" })).toHaveProperty(
      "response",
    );
    await expect(
      parse(request, { events: "custom", customEvents: "user created" }),
    ).rejects.toThrow("is not an event type");
  });

  test("a signed request that is not an event is rejected", async () => {
    await expect(parse(await signedRequest({ hello: "world" }))).rejects.toThrow(
      "not a Clerk event",
    );
  });

  test("the install test checks the format of the signing secret", async () => {
    const { http } = fakeHttp([]);
    const test = installOf("clerk", "webhook")?.test;
    expect(await test?.({ values: webhookInstall, http, net: noNet })).toContain("right format");
    await expect(
      test?.({ values: { signingSecret: "whsec_!!!" }, http, net: noNet }),
    ).rejects.toThrow("signing secret is not valid");
    await expect(test?.({ values: {}, http, net: noNet })).rejects.toThrow("no signing secret");
  });
});
