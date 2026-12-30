import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { secretKeyOf } from "./api.ts";
import { apiBase, callClerk, isLiveKey, isRecord, listItems, maxListResults } from "./api.ts";
import {
  accessChanges,
  emailOf,
  expiryDaysOf,
  idOf,
  invitationStatuses,
  isBlank,
  limitOf,
  metadataOf,
  optionalText,
  pathIdOf,
  requireFilled,
  sessionStatuses,
  userOrderParams,
  userOrders,
  withoutEmpty,
} from "./input.ts";
import {
  eventOutput,
  invitationListOutput,
  invitationOutput,
  membershipListOutput,
  membershipOutput,
  organizationInvitationOutput,
  organizationListOutput,
  organizationOutput,
  sessionListOutput,
  sessionOutput,
  userCountOutput,
  userListOutput,
  userOutput,
} from "./outputs.ts";
import { clerkSamples } from "./samples.ts";
import { clerkSetup, clerkWebhookSetup } from "./setup.ts";
import { shapeOf } from "./shape.ts";
import {
  eventPatternsOf,
  eventPayloadOf,
  eventPresets,
  eventTypeOf,
  isWanted,
  rejectionOf,
  signingKeyOf,
} from "./webhook.ts";

const defaultLimit = 100;

const defaultRole = "org:member";

const userField: FieldSpec = {
  kind: "text",
  name: "userId",
  label: "User ID",
  placeholder: "{{ trigger.data.id }}",
  help: "The Clerk ID of the user. It starts with user_.",
};

const organizationField: FieldSpec = {
  kind: "text",
  name: "organizationId",
  label: "Organization ID",
  placeholder: "org_2abc...",
  help: "The Clerk ID of the organization. It starts with org_.",
};

const roleField: FieldSpec = {
  kind: "text",
  name: "role",
  label: "Role",
  placeholder: defaultRole,
  help: "The key of the role, such as org:admin or org:member.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const publicMetadataField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "publicMetadata",
  label: "Public metadata",
  help: "Optional. A JSON object your frontend can read but not change.",
};

const privateMetadataField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "privateMetadata",
  label: "Private metadata",
  help: "Optional. A JSON object only your backend can read.",
};

const redirectField: FieldSpec = {
  kind: "text",
  name: "redirectUrl",
  label: "Redirect URL",
  placeholder: "https://example.com/welcome",
  help: "Optional. Where the link in the invitation email sends the person.",
};

const userFilterFields: FieldSpec[] = [
  {
    kind: "text",
    name: "email",
    label: "Email address",
    placeholder: "{{ trigger.body.email }}",
    help: "Optional. Only users with exactly this email address.",
  },
  {
    kind: "text",
    name: "search",
    label: "Search",
    help: "Optional. Matches part of a name, email address, phone number, username or user ID.",
  },
  {
    kind: "text",
    name: "username",
    label: "Username",
    help: "Optional. Only the user with exactly this username.",
  },
  {
    kind: "text",
    name: "externalId",
    label: "External ID",
    help: "Optional. Only the user with this ID from your own system.",
  },
];

const organizationSearchField: FieldSpec = {
  kind: "text",
  name: "search",
  label: "Search",
  help: "Optional. Matches part of a name, slug or organization ID.",
};

const userFilterConfig = {
  email: z.json().default(""),
  search: z.json().default(""),
  username: z.json().default(""),
  externalId: z.json().default(""),
};

const limitConfig = z.json().default(String(defaultLimit));

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Clerk has more than the most results asked for. Times are ISO dates.";

const userDocs =
  "id, email, phone, firstName, lastName, username, externalId, imageUrl, emailAddresses, phoneNumbers, publicMetadata, privateMetadata, unsafeMetadata, banned, locked, createdAt, updatedAt, lastSignInAt and lastActiveAt. email and phone are the primary ones, or null.";

const organizationDocs =
  "id, name, slug, imageUrl, membersCount, maxAllowedMemberships, publicMetadata, privateMetadata, createdAt and updatedAt";

const membershipDocs =
  "id, role, publicUserData { userId, identifier, firstName, lastName, imageUrl }, organization, publicMetadata, createdAt and updatedAt";

function userQuery(config: {
  email: JsonValue;
  search: JsonValue;
  username: JsonValue;
  externalId: JsonValue;
}) {
  const fields = withoutEmpty({
    email_address: optionalText(config.email),
    query: optionalText(config.search),
    username: optionalText(config.username),
    external_id: optionalText(config.externalId),
  });
  return fields as Record<string, string>;
}

function listOutput(result: { items: JsonValue[]; hasMore: boolean }) {
  const items = result.items.map(shapeOf);
  return { count: items.length, hasMore: result.hasMore, items };
}

function requireUser(config: Record<string, JsonValue>) {
  return isBlank(config.userId) ? "Enter a user ID." : null;
}

function requireOrganization(config: Record<string, JsonValue>) {
  return isBlank(config.organizationId) ? "Enter an organization ID." : null;
}

function requireMember(config: Record<string, JsonValue>) {
  return requireOrganization(config) ?? requireUser(config);
}

function userUrl(config: { userId: JsonValue }, path = "") {
  return `${apiBase}/users/${pathIdOf(config.userId, "a user ID")}${path}`;
}

function organizationUrl(config: { organizationId: JsonValue }, path = "") {
  return `${apiBase}/organizations/${pathIdOf(config.organizationId, "an organization ID")}${path}`;
}

function memberUrl(config: { organizationId: JsonValue; userId: JsonValue }) {
  return organizationUrl(config, `/memberships/${pathIdOf(config.userId, "a user ID")}`);
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireChanges(changes: Record<string, JsonValue>) {
  if (Object.keys(changes).length === 0) throw new Error("Fill in at least one field to change.");
  return changes;
}

export const clerkPlugin = definePlugin({
  id: "clerk",
  name: "Clerk",
  description: "Manage users, organizations and invitations, and react to sign-ups and sessions.",
  icon: "UserCircle",
  hosts: ["api.clerk.com"],
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${secretKeyOf(values)}` } }),
      label: "Clerk instance",
      description: "Manage the users, organizations and invitations of one Clerk instance.",
      setupGuide: "/plugins/clerk/#set-up-an-instance",
      setup: clerkSetup,
      fields: [{ kind: "secret", name: "secretKey", label: "Secret key", placeholder: "sk_..." }],
      test: async ({ values, http, signal }) => {
        const body = await callClerk({
          http,
          values,
          signal,
          request: { url: `${apiBase}/users/count` },
        });
        const total = isRecord(body) && typeof body.total_count === "number" ? body.total_count : 0;
        const kind = isLiveKey(values) ? "production" : "development";
        return `Connected to a ${kind} instance with ${total} ${total === 1 ? "user" : "users"}.`;
      },
    },
    webhook: {
      label: "Clerk webhook endpoint",
      description: "Lets the Clerk Event trigger receive events from Clerk, such as sign-ups.",
      setupGuide: "/plugins/clerk/#set-up-a-webhook-endpoint",
      setup: clerkWebhookSetup,
      fields: [
        {
          kind: "secret",
          name: "signingSecret",
          label: "Signing secret",
          placeholder: "whsec_...",
        },
      ],
      test: async ({ values }) => {
        signingKeyOf(values);
        return "The signing secret has the right format. It is checked for real when the first event arrives.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Clerk Event",
      description:
        "Start the workflow when a user signs up, a session starts or an organization changes.",
      keyPrefix: "clerk_event",
      install: "webhook",
      docs: {
        result:
          "{ type, id, eventAt, instanceId, data, event }. type is the event name such as user.created. data is the user, session or organization the event is about, in the same form the Clerk actions return. event is the full Clerk payload. Runs only while the workflow is published and on. Clerk can deliver an event twice or out of order, so use id to skip repeats. A deleted object has only data.id and data.deleted.",
      },
      output: eventOutput,
      sample: clerkSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          help: "Events the endpoint in Clerk sends but this list leaves out are ignored.",
          options: [
            { value: "all", label: "Every event" },
            { value: "users", label: "Users" },
            { value: "sessions", label: "Sessions" },
            { value: "organizations", label: "Organizations" },
            { value: "memberships", label: "Organization memberships" },
            { value: "invitations", label: "Organization invitations" },
            { value: "custom", label: "A list of event types" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "user.created\nsession.*",
          help: "One Clerk event type per line. End with .* to take every event of one kind.",
          showWhen: { field: "events", equals: ["custom"] },
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event type."
          : null,
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const rejection = await rejectionOf(request, installed);
        if (rejection) return answerOf(401, { error: rejection });
        const patterns = eventPatternsOf(config.events, config.customEvents);
        if (!isWanted(eventTypeOf(request.body), patterns)) {
          return answerOf(200, { skipped: true });
        }
        return { payload: eventPayloadOf(request.body, request.headers["svix-id"]) };
      },
    },
  },
  actions: {
    get_user: {
      label: "Get User",
      description: "Look up a user by their Clerk ID.",
      keyPrefix: "user",
      install: "api_key",
      docs: { result: `A user with ${userDocs}` },
      output: userOutput,
      sample: clerkSamples.user,
      config: z.object({ userId: z.json().default("") }),
      fields: [userField],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that user",
          request: { url: userUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    find_users: {
      label: "Find Users",
      description: "Find users by email address, name, username or your own ID.",
      keyPrefix: "users",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item is a user as returned by Get User. Leave every filter empty to list all users.`,
      },
      output: userListOutput,
      sample: clerkSamples.userList,
      config: z.object({
        ...userFilterConfig,
        order: z.enum(userOrders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        ...userFilterFields,
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "last_active", label: "Last active first" },
            { value: "last_sign_in", label: "Last signed in first" },
          ],
        },
        limitField,
      ],
      run: async ({ node, config, installed, http, signal }) => {
        requireFilled(node.config, config, userFilterFields);
        const result = await listItems({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: `${apiBase}/users`,
            query: { ...userQuery(config), order_by: userOrderParams[config.order] },
          },
        });
        return { output: listOutput(result) };
      },
    },
    count_users: {
      label: "Count Users",
      description: "Count every user, or the users that match a filter.",
      keyPrefix: "user_count",
      install: "api_key",
      docs: { result: "{ count }. Leave every filter empty to count all users." },
      output: userCountOutput,
      config: z.object(userFilterConfig),
      fields: userFilterFields,
      run: async ({ node, config, installed, http, signal }) => {
        requireFilled(node.config, config, userFilterFields);
        const body = await callClerk({
          http,
          values: installed,
          signal,
          request: { url: `${apiBase}/users/count`, query: userQuery(config) },
        });
        return { output: { count: isRecord(body) ? (body.total_count ?? 0) : 0 } };
      },
    },
    create_user: {
      label: "Create User",
      description: "Add a user to your Clerk instance.",
      keyPrefix: "new_user",
      install: "api_key",
      docs: {
        result: `The new user with ${userDocs} Without a password the user signs in with an email code, a link or a social account, whichever your instance allows.`,
      },
      output: userOutput,
      sample: clerkSamples.user,
      config: z.object({
        email: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        username: z.json().default(""),
        password: z.json().default(""),
        externalId: z.json().default(""),
        publicMetadata: z.json().default(""),
        privateMetadata: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "{{ trigger.body.email }}",
        },
        { kind: "text", name: "firstName", label: "First name" },
        { kind: "text", name: "lastName", label: "Last name" },
        { kind: "text", name: "username", label: "Username", help: "Optional." },
        {
          kind: "text",
          name: "password",
          label: "Password",
          placeholder: "{{ secrets.NEW_USER_PASSWORD }}",
          help: "Optional. Leave empty to create the user without a password.",
        },
        {
          kind: "text",
          name: "externalId",
          label: "External ID",
          help: "Optional. The ID of this user in your own system.",
        },
        publicMetadataField,
        privateMetadataField,
      ],
      validate: (config) => (isBlank(config.email) ? "Enter an email address." : null),
      run: async ({ config, installed, http, signal }) => {
        const password = optionalText(config.password);
        const body = await callClerk({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/users`,
            json: withoutEmpty({
              email_address: [emailOf(config.email)],
              first_name: optionalText(config.firstName),
              last_name: optionalText(config.lastName),
              username: optionalText(config.username),
              external_id: optionalText(config.externalId),
              password,
              skip_password_requirement: password ? null : true,
              public_metadata: metadataOf(config.publicMetadata, "Public metadata"),
              private_metadata: metadataOf(config.privateMetadata, "Private metadata"),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_user: {
      label: "Update User",
      description: "Change the name, username, password or external ID of a user.",
      keyPrefix: "updated_user",
      install: "api_key",
      docs: {
        result: `The user after the change, with ${userDocs} Fields left empty stay as they are.`,
      },
      output: userOutput,
      sample: clerkSamples.updatedUser,
      config: z.object({
        userId: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        username: z.json().default(""),
        externalId: z.json().default(""),
        password: z.json().default(""),
      }),
      fields: [
        userField,
        { kind: "text", name: "firstName", label: "First name" },
        { kind: "text", name: "lastName", label: "Last name" },
        { kind: "text", name: "username", label: "Username" },
        { kind: "text", name: "externalId", label: "External ID" },
        {
          kind: "text",
          name: "password",
          label: "New password",
          help: "Leave empty to keep the current password.",
        },
      ],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that user",
          request: {
            method: "PATCH",
            url: userUrl(config),
            json: requireChanges(
              withoutEmpty({
                first_name: optionalText(config.firstName),
                last_name: optionalText(config.lastName),
                username: optionalText(config.username),
                external_id: optionalText(config.externalId),
                password: optionalText(config.password),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_user_metadata: {
      label: "Update User Metadata",
      description: "Save your own details on a user, such as a plan or a role.",
      keyPrefix: "user_metadata",
      install: "api_key",
      docs: {
        result: `The user after the change, with ${userDocs} The JSON is merged into what is already saved, and a key set to null is removed.`,
      },
      output: userOutput,
      sample: clerkSamples.updatedUser,
      config: z.object({
        userId: z.json().default(""),
        publicMetadata: z.json().default(""),
        privateMetadata: z.json().default(""),
        unsafeMetadata: z.json().default(""),
      }),
      fields: [
        userField,
        publicMetadataField,
        privateMetadataField,
        {
          kind: "code",
          language: "json",
          name: "unsafeMetadata",
          label: "Unsafe metadata",
          help: "Optional. A JSON object the user can change from your frontend, so do not trust it.",
        },
      ],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that user",
          request: {
            method: "PATCH",
            url: userUrl(config, "/metadata"),
            json: requireChanges(
              withoutEmpty({
                public_metadata: metadataOf(config.publicMetadata, "Public metadata"),
                private_metadata: metadataOf(config.privateMetadata, "Private metadata"),
                unsafe_metadata: metadataOf(config.unsafeMetadata, "Unsafe metadata"),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    set_user_access: {
      label: "Ban or Lock User",
      description: "Ban, unban, lock or unlock a user.",
      keyPrefix: "user_access",
      install: "api_key",
      docs: {
        result: `The user after the change, with ${userDocs} A banned user is signed out everywhere and cannot sign in until unbanned. A locked user cannot sign in until unlocked or until the lockout time of your instance passes.`,
      },
      output: userOutput,
      sample: (config) => clerkSamples.userAccess(config.change),
      config: z.object({
        userId: z.json().default(""),
        change: z.enum(accessChanges).default("ban"),
      }),
      fields: [
        userField,
        {
          kind: "select",
          name: "change",
          label: "Change",
          options: [
            { value: "ban", label: "Ban" },
            { value: "unban", label: "Unban" },
            { value: "lock", label: "Lock" },
            { value: "unlock", label: "Unlock" },
          ],
        },
      ],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that user",
          request: { method: "POST", url: userUrl(config, `/${config.change}`) },
        });
        return { output: shapeOf(body) };
      },
    },
    list_sessions: {
      label: "List User Sessions",
      description: "See the sessions of a user, such as the devices they are signed in on.",
      keyPrefix: "sessions",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, userId, clientId, status, lastActiveAt, expireAt, abandonAt, createdAt, updatedAt and latestActivity.`,
      },
      output: sessionListOutput,
      sample: clerkSamples.sessionList,
      config: z.object({
        userId: z.json().default(""),
        status: z.enum(sessionStatuses).default("any"),
        limit: limitConfig,
      }),
      fields: [
        userField,
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "pending", label: "Pending" },
            { value: "ended", label: "Ended" },
            { value: "expired", label: "Expired" },
            { value: "removed", label: "Removed" },
            { value: "replaced", label: "Replaced" },
            { value: "revoked", label: "Revoked" },
            { value: "abandoned", label: "Abandoned" },
          ],
        },
        limitField,
      ],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          missing: "that user",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: `${apiBase}/sessions`,
            query: {
              user_id: idOf(config.userId, "a user ID"),
              ...(config.status === "any" ? {} : { status: config.status }),
            },
          },
        });
        return { output: listOutput(result) };
      },
    },
    revoke_session: {
      label: "Revoke Session",
      description: "Sign a user out of one session.",
      keyPrefix: "revoked_session",
      install: "api_key",
      docs: {
        result:
          "The session after it was revoked, with id, userId, status, lastActiveAt, expireAt, createdAt and updatedAt.",
      },
      output: sessionOutput,
      sample: clerkSamples.revokedSession,
      config: z.object({ sessionId: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "sessionId",
          label: "Session ID",
          placeholder: "{{ trigger.data.id }}",
          help: "The Clerk ID of the session. It starts with sess_.",
        },
      ],
      validate: (config) => (isBlank(config.sessionId) ? "Enter a session ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that session",
          request: {
            method: "POST",
            url: `${apiBase}/sessions/${pathIdOf(config.sessionId, "a session ID")}/revoke`,
          },
        });
        return { output: shapeOf(body) };
      },
    },
    get_organization: {
      label: "Get Organization",
      description: "Look up an organization by its ID or slug.",
      keyPrefix: "organization",
      install: "api_key",
      docs: { result: `An organization with ${organizationDocs}.` },
      output: organizationOutput,
      sample: clerkSamples.organization,
      config: z.object({ organizationId: z.json().default("") }),
      fields: [
        {
          ...organizationField,
          label: "Organization ID or slug",
          help: "The org_ ID or the slug.",
        },
      ],
      validate: requireOrganization,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that organization",
          request: { url: organizationUrl(config), query: { include_members_count: "true" } },
        });
        return { output: shapeOf(body) };
      },
    },
    list_organizations: {
      label: "List Organizations",
      description: "List the organizations of your instance, or search them by name.",
      keyPrefix: "organizations",
      install: "api_key",
      docs: { result: `${listDocs} Each item has ${organizationDocs}.` },
      output: organizationListOutput,
      sample: clerkSamples.organizationList,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [organizationSearchField, limitField],
      run: async ({ node, config, installed, http, signal }) => {
        requireFilled(node.config, config, [organizationSearchField]);
        const search = optionalText(config.search);
        const result = await listItems({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: `${apiBase}/organizations`,
            query: { include_members_count: "true", ...(search ? { query: search } : {}) },
          },
        });
        return { output: listOutput(result) };
      },
    },
    create_organization: {
      label: "Create Organization",
      description: "Add an organization, with a user as its first admin.",
      keyPrefix: "new_organization",
      install: "api_key",
      docs: { result: `The new organization with ${organizationDocs}.` },
      output: organizationOutput,
      sample: clerkSamples.newOrganization,
      config: z.object({
        name: z.json().default(""),
        createdBy: z.json().default(""),
        slug: z.json().default(""),
        publicMetadata: z.json().default(""),
        privateMetadata: z.json().default(""),
      }),
      fields: [
        { kind: "text", name: "name", label: "Name", placeholder: "Acme Inc" },
        {
          kind: "text",
          name: "createdBy",
          label: "Admin user ID",
          placeholder: "{{ trigger.data.id }}",
          help: "Optional. The user who becomes the first admin of the organization.",
        },
        {
          kind: "text",
          name: "slug",
          label: "Slug",
          placeholder: "acme",
          help: "Optional. Clerk makes one from the name when this is empty.",
        },
        publicMetadataField,
        privateMetadataField,
      ],
      validate: (config) => (isBlank(config.name) ? "Enter a name." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "the admin user",
          request: {
            method: "POST",
            url: `${apiBase}/organizations`,
            json: withoutEmpty({
              name: idOf(config.name, "a name"),
              created_by: optionalText(config.createdBy),
              slug: optionalText(config.slug),
              public_metadata: metadataOf(config.publicMetadata, "Public metadata"),
              private_metadata: metadataOf(config.privateMetadata, "Private metadata"),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_organization: {
      label: "Update Organization",
      description: "Change the name or slug of an organization.",
      keyPrefix: "updated_organization",
      install: "api_key",
      docs: {
        result: `The organization after the change, with ${organizationDocs}. Fields left empty stay as they are.`,
      },
      output: organizationOutput,
      sample: clerkSamples.updatedOrganization,
      config: z.object({
        organizationId: z.json().default(""),
        name: z.json().default(""),
        slug: z.json().default(""),
      }),
      fields: [
        organizationField,
        { kind: "text", name: "name", label: "Name" },
        { kind: "text", name: "slug", label: "Slug" },
      ],
      validate: requireOrganization,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that organization",
          request: {
            method: "PATCH",
            url: organizationUrl(config),
            json: requireChanges(
              withoutEmpty({
                name: optionalText(config.name),
                slug: optionalText(config.slug),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_organization_metadata: {
      label: "Update Organization Metadata",
      description: "Save your own details on an organization, such as a plan.",
      keyPrefix: "organization_metadata",
      install: "api_key",
      docs: {
        result: `The organization after the change, with ${organizationDocs}. The JSON is merged into what is already saved, and a key set to null is removed.`,
      },
      output: organizationOutput,
      sample: clerkSamples.updatedOrganization,
      config: z.object({
        organizationId: z.json().default(""),
        publicMetadata: z.json().default(""),
        privateMetadata: z.json().default(""),
      }),
      fields: [organizationField, publicMetadataField, privateMetadataField],
      validate: requireOrganization,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that organization",
          request: {
            method: "PATCH",
            url: organizationUrl(config, "/metadata"),
            json: requireChanges(
              withoutEmpty({
                public_metadata: metadataOf(config.publicMetadata, "Public metadata"),
                private_metadata: metadataOf(config.privateMetadata, "Private metadata"),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    list_members: {
      label: "List Organization Members",
      description: "See who belongs to an organization and with which role.",
      keyPrefix: "members",
      install: "api_key",
      docs: { result: `${listDocs} Each item has ${membershipDocs}.` },
      output: membershipListOutput,
      sample: clerkSamples.membershipList,
      config: z.object({ organizationId: z.json().default(""), limit: limitConfig }),
      fields: [organizationField, limitField],
      validate: requireOrganization,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          missing: "that organization",
          max: limitOf(config.limit, defaultLimit),
          request: { url: organizationUrl(config, "/memberships") },
        });
        return { output: listOutput(result) };
      },
    },
    list_user_organizations: {
      label: "List User's Organizations",
      description: "See the organizations a user belongs to and their role in each.",
      keyPrefix: "user_organizations",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has ${membershipDocs}. organization holds the name, slug and ID.`,
      },
      output: membershipListOutput,
      sample: clerkSamples.membershipList,
      config: z.object({ userId: z.json().default(""), limit: limitConfig }),
      fields: [userField, limitField],
      validate: requireUser,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          missing: "that user",
          max: limitOf(config.limit, defaultLimit),
          request: { url: userUrl(config, "/organization_memberships") },
        });
        return { output: listOutput(result) };
      },
    },
    add_member: {
      label: "Add Organization Member",
      description: "Add a user to an organization without an invitation.",
      keyPrefix: "new_member",
      install: "api_key",
      docs: { result: `The new membership with ${membershipDocs}.` },
      output: membershipOutput,
      sample: clerkSamples.membership,
      config: z.object({
        organizationId: z.json().default(""),
        userId: z.json().default(""),
        role: z.json().default(defaultRole),
      }),
      fields: [organizationField, userField, roleField],
      validate: requireMember,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that organization or user",
          request: {
            method: "POST",
            url: organizationUrl(config, "/memberships"),
            json: {
              user_id: idOf(config.userId, "a user ID"),
              role: idOf(config.role, "a role"),
            },
          },
        });
        return { output: shapeOf(body) };
      },
    },
    change_member_role: {
      label: "Change Member Role",
      description: "Give a member of an organization a different role.",
      keyPrefix: "member_role",
      install: "api_key",
      docs: { result: `The membership after the change, with ${membershipDocs}.` },
      output: membershipOutput,
      sample: clerkSamples.changedMembership,
      config: z.object({
        organizationId: z.json().default(""),
        userId: z.json().default(""),
        role: z.json().default(""),
      }),
      fields: [organizationField, userField, roleField],
      validate: (config) =>
        requireMember(config) ?? (isBlank(config.role) ? "Enter a role." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that membership",
          request: {
            method: "PATCH",
            url: memberUrl(config),
            json: { role: idOf(config.role, "a role") },
          },
        });
        return { output: shapeOf(body) };
      },
    },
    remove_member: {
      label: "Remove Organization Member",
      description: "Take a user out of an organization. Their account stays.",
      keyPrefix: "removed_member",
      install: "api_key",
      docs: { result: `The membership that was removed, with ${membershipDocs}.` },
      output: membershipOutput,
      sample: clerkSamples.membership,
      config: z.object({
        organizationId: z.json().default(""),
        userId: z.json().default(""),
      }),
      fields: [organizationField, userField],
      validate: requireMember,
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that membership",
          request: { method: "DELETE", url: memberUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    invite_user: {
      label: "Invite User",
      description: "Email someone an invitation to sign up.",
      keyPrefix: "invitation",
      install: "api_key",
      docs: {
        result:
          "{ id, emailAddress, status, url, revoked, publicMetadata, createdAt, updatedAt, expiresAt }. status is pending, accepted, revoked or expired. url is the invitation link, to send yourself when Clerk does not send the email. Clerk allows 100 invitations an hour.",
      },
      output: invitationOutput,
      sample: clerkSamples.invitation,
      config: z.object({
        email: z.json().default(""),
        notify: z.enum(["yes", "no"]).default("yes"),
        redirectUrl: z.json().default(""),
        expiresInDays: z.json().default(""),
        publicMetadata: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "{{ trigger.body.email }}",
        },
        {
          kind: "select",
          name: "notify",
          label: "Invitation email",
          options: [
            { value: "yes", label: "Clerk sends it" },
            { value: "no", label: "Do not send, only make the link" },
          ],
        },
        redirectField,
        {
          kind: "text",
          name: "expiresInDays",
          label: "Days until it expires",
          help: "Optional. From 1 to 365. Default 30.",
        },
        {
          ...publicMetadataField,
          help: "Optional. A JSON object saved on the user once they sign up.",
        },
      ],
      validate: (config) => (isBlank(config.email) ? "Enter an email address." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/invitations`,
            json: withoutEmpty({
              email_address: emailOf(config.email),
              notify: config.notify === "yes",
              redirect_url: optionalText(config.redirectUrl),
              expires_in_days: expiryDaysOf(config.expiresInDays),
              public_metadata: metadataOf(config.publicMetadata, "Public metadata"),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    list_invitations: {
      label: "List Invitations",
      description: "See the invitations to sign up that were sent.",
      keyPrefix: "invitations",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, emailAddress, status, url, revoked, publicMetadata, createdAt, updatedAt and expiresAt.`,
      },
      output: invitationListOutput,
      sample: clerkSamples.invitationList,
      config: z.object({
        status: z.enum(invitationStatuses).default("any"),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "pending", label: "Pending" },
            { value: "accepted", label: "Accepted" },
            { value: "revoked", label: "Revoked" },
            { value: "expired", label: "Expired" },
          ],
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: `${apiBase}/invitations`,
            query: config.status === "any" ? {} : { status: config.status },
          },
        });
        return { output: listOutput(result) };
      },
    },
    revoke_invitation: {
      label: "Revoke Invitation",
      description: "Cancel an invitation to sign up that has not been accepted.",
      keyPrefix: "revoked_invitation",
      install: "api_key",
      docs: {
        result: "The invitation after it was revoked, with id, emailAddress, status and revoked.",
      },
      output: invitationOutput,
      sample: clerkSamples.revokedInvitation,
      config: z.object({ invitationId: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "invitationId",
          label: "Invitation ID",
          help: "The Clerk ID of the invitation. It starts with inv_.",
        },
      ],
      validate: (config) => (isBlank(config.invitationId) ? "Enter an invitation ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that invitation",
          request: {
            method: "POST",
            url: `${apiBase}/invitations/${pathIdOf(config.invitationId, "an invitation ID")}/revoke`,
          },
        });
        return { output: shapeOf(body) };
      },
    },
    invite_to_organization: {
      label: "Invite to Organization",
      description: "Email someone an invitation to join an organization.",
      keyPrefix: "organization_invitation",
      install: "api_key",
      docs: {
        result:
          "{ id, emailAddress, role, organizationId, status, url, publicMetadata, createdAt, updatedAt, expiresAt }. status is pending, accepted, revoked or expired. Clerk allows 250 organization invitations an hour.",
      },
      output: organizationInvitationOutput,
      sample: clerkSamples.organizationInvitation,
      config: z.object({
        organizationId: z.json().default(""),
        email: z.json().default(""),
        role: z.json().default(defaultRole),
        inviterUserId: z.json().default(""),
        redirectUrl: z.json().default(""),
      }),
      fields: [
        organizationField,
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "{{ trigger.body.email }}",
        },
        roleField,
        {
          kind: "text",
          name: "inviterUserId",
          label: "Inviter user ID",
          help: "Optional. The member the invitation email names as the sender.",
        },
        redirectField,
      ],
      validate: (config) =>
        requireOrganization(config) ?? (isBlank(config.email) ? "Enter an email address." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that organization or inviter",
          request: {
            method: "POST",
            url: organizationUrl(config, "/invitations"),
            json: withoutEmpty({
              email_address: emailOf(config.email),
              role: idOf(config.role, "a role"),
              inviter_user_id: optionalText(config.inviterUserId),
              redirect_url: optionalText(config.redirectUrl),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    revoke_organization_invitation: {
      label: "Revoke Organization Invitation",
      description: "Cancel an invitation to an organization that has not been accepted.",
      keyPrefix: "revoked_organization_invitation",
      install: "api_key",
      docs: {
        result:
          "The invitation after it was revoked, with id, emailAddress, role, organizationId and status.",
      },
      output: organizationInvitationOutput,
      sample: clerkSamples.revokedOrganizationInvitation,
      config: z.object({
        organizationId: z.json().default(""),
        invitationId: z.json().default(""),
      }),
      fields: [
        organizationField,
        {
          kind: "text",
          name: "invitationId",
          label: "Invitation ID",
          help: "The Clerk ID of the organization invitation. It starts with orginv_.",
        },
      ],
      validate: (config) =>
        requireOrganization(config) ??
        (isBlank(config.invitationId) ? "Enter an invitation ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const invitationId = pathIdOf(config.invitationId, "an invitation ID");
        const body = await callClerk({
          http,
          values: installed,
          signal,
          missing: "that invitation",
          request: {
            method: "POST",
            url: organizationUrl(config, `/invitations/${invitationId}/revoke`),
            json: {},
          },
        });
        return { output: shapeOf(body) };
      },
    },
  },
});
