import { and, desc, eq, sql } from "drizzle-orm";

import { isMcpScope } from "#shared/mcp/scopes.ts";

import { db } from "../db/index";
import {
  mcpActivity,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  userSettings,
} from "../db/schema";

export async function hasConsent(userId: string, clientId: string) {
  const [found] = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .limit(1);
  return Boolean(found);
}

export async function clientSummary(clientId: string) {
  const [found] = await db
    .select({
      clientId: oauthClient.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      icon: oauthClient.icon,
      redirectUris: oauthClient.redirectUris,
      disabled: oauthClient.disabled,
    })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId));
  if (!found || found.disabled) return null;
  const redirectHosts = [
    ...new Set(
      ((found.redirectUris as string[] | null) ?? []).flatMap((uri) => {
        try {
          return [new URL(uri).host || new URL(uri).protocol.replace(":", "")];
        } catch {
          return [];
        }
      }),
    ),
  ];
  return {
    clientId: found.clientId,
    name: found.name,
    uri: found.uri,
    icon: found.icon,
    redirectHosts,
  };
}

export async function listConnections(userId: string) {
  const lastUsed = db
    .select({
      clientId: mcpActivity.clientId,
      lastUsedAt: sql<number | null>`max(${mcpActivity.createdAt})`.as("last_used_at"),
    })
    .from(mcpActivity)
    .where(eq(mcpActivity.userId, userId))
    .groupBy(mcpActivity.clientId)
    .as("last_used");
  const rows = await db
    .select({
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      lastUsedAt: lastUsed.lastUsedAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .leftJoin(lastUsed, eq(lastUsed.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));
  return rows.map((row) => ({
    clientId: row.clientId,
    name: row.name,
    uri: row.uri,
    scopes: ((row.scopes as string[] | null) ?? []).filter(isMcpScope),
    createdAt: row.createdAt?.getTime() ?? null,
    lastUsedAt: row.lastUsedAt === null ? null : Number(row.lastUsedAt),
  }));
}

export async function revokeConnection(userId: string, clientId: string) {
  await db.batch([
    db
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId))),
    db
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId))),
    db
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId))),
  ]);
}

export async function setActivityLog(userId: string, enabled: boolean) {
  await db
    .insert(userSettings)
    .values({ userId, mcpActivityLog: enabled })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { mcpActivityLog: enabled, updatedAt: new Date() },
    });
}
