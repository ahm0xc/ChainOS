import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const exampleTime = "2026-01-15T09:30:00.000Z";

const createdAt = out.string("When it was created.", exampleTime);

const updatedAt = out.string("When it was last changed.", exampleTime);

function listOf(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} are in items.`, 2),
    hasMore: out.boolean(`Whether Clerk has more ${things} than were asked for.`),
    items: out.list(item, `The ${things} that were found.`),
  });
}

export const userOutput = out.record("The user.", {
  id: out.string("The Clerk ID of the user.", "user_2abcDEF123"),
  email: out.nullable(out.string("The primary email address.", "ada@example.com")),
  phone: out.nullable(out.string("The primary phone number.", "+14155550123")),
  firstName: out.nullable(out.string("The first name.", "Ada")),
  lastName: out.nullable(out.string("The last name.", "Lovelace")),
  username: out.nullable(out.string("The username.", "ada")),
  externalId: out.nullable(out.string("The ID of the user in your own system.", "42")),
  imageUrl: out.string("The link to the profile picture.", "https://img.clerk.com/abc"),
  primaryEmailAddressId: out.nullable(
    out.string("The ID of the primary email address.", "idn_2abcDEF123"),
  ),
  primaryPhoneNumberId: out.nullable(
    out.string("The ID of the primary phone number.", "idn_2abcDEF456"),
  ),
  emailAddresses: out.list(
    out.record("An email address of the user.", {
      id: out.string("The ID of the email address.", "idn_2abcDEF123"),
      emailAddress: out.string("The email address.", "ada@example.com"),
    }),
    "Every email address of the user.",
  ),
  phoneNumbers: out.list(
    out.record("A phone number of the user.", {
      id: out.string("The ID of the phone number.", "idn_2abcDEF456"),
      phoneNumber: out.string("The phone number.", "+14155550123"),
    }),
    "Every phone number of the user.",
  ),
  publicMetadata: out.record("Data your app and the user's browser can read."),
  privateMetadata: out.record("Data only your servers can read."),
  unsafeMetadata: out.record("Data the user's browser can read and change."),
  banned: out.boolean("Whether the user is banned."),
  locked: out.boolean("Whether the user is locked out."),
  createdAt: out.string("When the user signed up.", exampleTime),
  updatedAt,
  lastSignInAt: out.nullable(out.string("When the user last signed in.", exampleTime)),
  lastActiveAt: out.nullable(out.string("When the user was last active.", exampleTime)),
});

export const userListOutput = listOf(userOutput, "users");

export const userCountOutput = out.object({
  count: out.number("How many users match.", 7),
});

export const sessionOutput = out.record("The session.", {
  id: out.string("The Clerk ID of the session.", "sess_2abcDEF123"),
  userId: out.string("The ID of the user the session belongs to.", "user_2abcDEF123"),
  clientId: out.string("The ID of the browser or device.", "client_2abcDEF123"),
  status: out.string("The state of the session.", "active"),
  lastActiveAt: out.string("When the session was last used.", exampleTime),
  expireAt: out.string("When the session expires.", exampleTime),
  abandonAt: out.string("When the session is given up if it is not used.", exampleTime),
  createdAt,
  updatedAt,
  latestActivity: out.optional(
    out.nullable(out.record("The device and place the session was last used from.")),
  ),
});

export const sessionListOutput = listOf(sessionOutput, "sessions");

export const organizationOutput = out.record("The organization.", {
  id: out.string("The Clerk ID of the organization.", "org_2abcDEF123"),
  name: out.string("The name of the organization.", "Acme"),
  slug: out.nullable(out.string("The short name used in links.", "acme")),
  imageUrl: out.string("The link to the logo.", "https://img.clerk.com/abc"),
  membersCount: out.optional(out.number("How many members the organization has.", 12)),
  maxAllowedMemberships: out.number("The most members the organization may have.", 5),
  publicMetadata: out.record("Data your app and the browser can read."),
  privateMetadata: out.record("Data only your servers can read."),
  createdAt,
  updatedAt,
});

export const organizationListOutput = listOf(organizationOutput, "organizations");

export const membershipOutput = out.record("The membership.", {
  id: out.string("The Clerk ID of the membership.", "orgmem_2abcDEF123"),
  role: out.string("The role of the member.", "org:member"),
  publicUserData: out.record("The member.", {
    userId: out.string("The Clerk ID of the member.", "user_2abcDEF123"),
    identifier: out.string("The email address or username of the member.", "ada@example.com"),
    firstName: out.nullable(out.string("The first name of the member.", "Ada")),
    lastName: out.nullable(out.string("The last name of the member.", "Lovelace")),
    imageUrl: out.string("The link to the member's profile picture.", "https://img.clerk.com/abc"),
  }),
  organization: out.record("The organization the member belongs to.", {
    id: out.string("The Clerk ID of the organization.", "org_2abcDEF123"),
    name: out.string("The name of the organization.", "Acme"),
    slug: out.nullable(out.string("The short name used in links.", "acme")),
  }),
  publicMetadata: out.record("Data your app and the browser can read."),
  createdAt,
  updatedAt,
});

export const membershipListOutput = listOf(membershipOutput, "memberships");

export const invitationOutput = out.record("The invitation.", {
  id: out.string("The Clerk ID of the invitation.", "inv_2abcDEF123"),
  emailAddress: out.string("The email address that was invited.", "ada@example.com"),
  status: out.string("Either pending, accepted, revoked or expired.", "pending"),
  url: out.optional(
    out.nullable(out.string("The invitation link.", "https://accounts.example.com/sign-up")),
  ),
  revoked: out.boolean("Whether the invitation was revoked."),
  publicMetadata: out.record("Data saved on the user when they sign up."),
  createdAt,
  updatedAt,
  expiresAt: out.optional(out.nullable(out.string("When the invitation expires.", exampleTime))),
});

export const invitationListOutput = listOf(invitationOutput, "invitations");

export const organizationInvitationOutput = out.record("The invitation.", {
  id: out.string("The Clerk ID of the invitation.", "orginv_2abcDEF123"),
  emailAddress: out.string("The email address that was invited.", "ada@example.com"),
  role: out.string("The role the person gets when they join.", "org:member"),
  organizationId: out.string("The ID of the organization.", "org_2abcDEF123"),
  status: out.string("Either pending, accepted, revoked or expired.", "pending"),
  url: out.optional(
    out.nullable(out.string("The invitation link.", "https://accounts.example.com/sign-up")),
  ),
  publicMetadata: out.record("Data saved on the membership when they join."),
  createdAt,
  updatedAt,
  expiresAt: out.optional(out.nullable(out.string("When the invitation expires.", exampleTime))),
});

export const eventOutput = out.object({
  type: out.string("The name of the event.", "user.created"),
  id: out.nullable(out.string("The ID of this delivery, to skip repeats.", "msg_2abcDEF123")),
  eventAt: out.nullable(out.string("When the event happened.", exampleTime)),
  instanceId: out.nullable(out.string("The ID of the Clerk instance.", "ins_2abcDEF123")),
  data: out.nullable(
    out.record("The user, session or organization the event is about.", {
      id: out.optional(out.string("The Clerk ID of the object.", "user_2abcDEF123")),
      deleted: out.optional(out.boolean("Whether the object was deleted.")),
    }),
  ),
  event: out.record("The full event as Clerk sent it.", {
    object: out.optional(out.string("The kind of payload.", "event")),
    type: out.string("The name of the event.", "user.created"),
    timestamp: out.optional(out.number("When the event happened, in milliseconds.", 1700000000000)),
    instance_id: out.optional(out.string("The ID of the Clerk instance.", "ins_2abcDEF123")),
    data: out.optional(out.record("The object as Clerk sent it.")),
  }),
});
