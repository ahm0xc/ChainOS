import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import type { accessChanges } from "./input.ts";
import { shapeOf } from "./shape.ts";

const signedUpAt = 1768469400000;

const changedAt = 1770127965000;

const activeAt = 1773129900000;

const expiresAt = 1773734700000;

const abandonedAt = 1775721900000;

const imageUrl = "https://img.clerk.com/eyJ0eXBlIjoiZGVmYXVsdCIsImlpZCI6Imluc18yYWJjIn0";

function rawUser(id: string, first: string, last: string, emailId: string, email: string) {
  return {
    object: "user",
    id,
    external_id: null,
    primary_email_address_id: emailId,
    primary_phone_number_id: null,
    username: null,
    first_name: first,
    last_name: last,
    image_url: imageUrl,
    has_image: false,
    public_metadata: { plan: "pro" },
    private_metadata: {},
    unsafe_metadata: {},
    email_addresses: [{ object: "email_address", id: emailId, email_address: email }],
    phone_numbers: [],
    password_enabled: false,
    two_factor_enabled: false,
    banned: false,
    locked: false,
    created_at: signedUpAt,
    updated_at: changedAt,
    last_sign_in_at: activeAt,
    last_active_at: activeAt,
  } satisfies JsonRecord;
}

const janeRaw = rawUser(
  "user_2xK7pQmN4vR8sT1uW3yZ5aB6cD9",
  "Jane",
  "Doe",
  "idn_2xK7pRtA1bC2dE3fG4hJ5kL6mN7",
  "jane.doe@example.com",
);

const johnRaw = rawUser(
  "user_2wH3jL9kM2nP5qR7sT0uV4xY8zA",
  "John",
  "Smith",
  "idn_2wH3jMpB8cD7eF6gH5jK4lM3nP2",
  "john.smith@example.com",
);

const organizationRaw = {
  object: "organization",
  id: "org_2yL4mN8pQ1rS5tU7vW9xZ3aB6cE",
  name: "Acme Inc",
  slug: "acme-inc",
  image_url: imageUrl,
  has_image: false,
  max_allowed_memberships: 5,
  public_metadata: { plan: "team" },
  private_metadata: {},
  created_by: janeRaw.id,
  created_at: signedUpAt,
  updated_at: changedAt,
} satisfies JsonRecord;

function rawMembership(role: string) {
  return {
    object: "organization_membership",
    id: "orgmem_2yM5nP9qR2sT6uV8wX0yZ4aC7dF",
    role,
    public_metadata: {},
    public_user_data: {
      user_id: janeRaw.id,
      first_name: janeRaw.first_name,
      last_name: janeRaw.last_name,
      image_url: imageUrl,
      has_image: false,
      identifier: "jane.doe@example.com",
    },
    organization: organizationRaw,
    created_at: signedUpAt,
    updated_at: changedAt,
  } satisfies JsonRecord;
}

function rawInvitation(status: string) {
  return {
    object: "invitation",
    id: "inv_2zN6pQ0rS3tU7vW9xY1zA5bD8eG",
    email_address: "new.user@example.com",
    public_metadata: {},
    revoked: status === "revoked",
    status,
    expires_at: abandonedAt,
    created_at: activeAt,
    updated_at: status === "pending" ? activeAt : expiresAt,
  } satisfies JsonRecord;
}

function rawOrganizationInvitation(status: string) {
  return {
    object: "organization_invitation",
    id: "orginv_2zP7qR1sT4uV8wX0yZ2aB6cE9fH",
    email_address: "new.member@example.com",
    role: "org:member",
    organization_id: organizationRaw.id,
    status,
    public_metadata: {},
    expires_at: abandonedAt,
    created_at: activeAt,
    updated_at: status === "pending" ? activeAt : expiresAt,
  } satisfies JsonRecord;
}

function rawSession(status: string) {
  return {
    object: "session",
    id: "sess_2yQ8rS2tU5vW9xY1zA3bC7dF0gJ",
    user_id: janeRaw.id,
    client_id: "client_2yR9sT3uV6wX0yZ2aB4cD8eG1hK",
    status,
    last_active_at: activeAt,
    expire_at: expiresAt,
    abandon_at: abandonedAt,
    created_at: activeAt,
    updated_at: activeAt,
  } satisfies JsonRecord;
}

function listOf(items: JsonRecord[]): JsonValue {
  return { count: items.length, hasMore: false, items: items.map(shapeOf) };
}

const user = shapeOf(janeRaw);

const organization = shapeOf(organizationRaw);

const membership = shapeOf(rawMembership("org:member"));

export const clerkSamples = {
  event: {
    type: "user.created",
    id: "msg_2yS0tU4vW7xY1zA3bC5dE9fH2jL",
    eventAt: new Date(signedUpAt).toISOString(),
    instanceId: "ins_2aB3cD4eF5gH6jK7lM8nP9qR0sT",
    data: shapeOf(janeRaw),
    event: {
      object: "event",
      type: "user.created",
      timestamp: signedUpAt,
      instance_id: "ins_2aB3cD4eF5gH6jK7lM8nP9qR0sT",
      data: janeRaw,
    },
  } satisfies JsonValue,
  user,
  userList: listOf([janeRaw, johnRaw]),
  updatedUser: shapeOf({ ...janeRaw, updated_at: activeAt }),
  userAccess: (change: (typeof accessChanges)[number]) =>
    shapeOf({
      ...janeRaw,
      banned: change === "ban",
      locked: change === "lock",
      updated_at: activeAt,
    }),
  sessionList: listOf([rawSession("active")]),
  revokedSession: shapeOf(rawSession("revoked")),
  organization: shapeOf({ ...organizationRaw, members_count: 3 }),
  organizationList: listOf([{ ...organizationRaw, members_count: 3 }]),
  newOrganization: organization,
  updatedOrganization: shapeOf({ ...organizationRaw, updated_at: activeAt }),
  membership,
  membershipList: listOf([rawMembership("org:member")]),
  changedMembership: shapeOf(rawMembership("org:admin")),
  invitation: shapeOf(rawInvitation("pending")),
  invitationList: listOf([rawInvitation("pending")]),
  revokedInvitation: shapeOf(rawInvitation("revoked")),
  organizationInvitation: shapeOf(rawOrganizationInvitation("pending")),
  revokedOrganizationInvitation: shapeOf(rawOrganizationInvitation("revoked")),
};
