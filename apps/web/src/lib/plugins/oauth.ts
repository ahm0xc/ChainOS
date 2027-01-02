import { createHash, randomBytes } from "node:crypto";

import {
  createPluginHttp,
  createPluginMysql,
  createPluginNet,
  createPluginPostgres,
} from "@repo/engine";
import { oauthEndpointOf } from "@repo/engine";
import type { InstallValues, OAuthDefinition } from "@repo/engine";
import { installOf } from "@repo/engine/registry";
import { setCookie } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { ownedProject } from "~/lib/access";
import { auth } from "~/lib/auth";
import { decryptSecret, encryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project } from "~/lib/db/schema";
import { sameOriginReturnPath, withReturnQuery } from "~/lib/return-path";
import { engineLimits } from "~/lib/runner/limits";

import { managedClientOf, managedClientValues, withManagedClient } from "./managed-clients";
import { oauthProviderOf } from "./oauth-provider";
import type { StartPluginOAuthInput } from "./schemas";
import {
  assertPluginNameFree,
  findOwnedPlugin,
  saveConnectedPlugin,
  startValuesOf,
} from "./service";

type Pending = {
  nonce: string;
  userId: string;
  projectId: string;
  installedPluginId: string | null;
  plugin: string;
  type: string;
  name: string;
  managedClient: string | null;
  clientId: string;
  clientSecret: string;
  kept: InstallValues;
  scopes: string[];
  verifier: string;
  expiresAt: number;
  returnTo: string | null;
};

const cookieName = "chainos_plugin_oauth";
const cookiePath = "/api/plugins/oauth";
const pendingLifetimeSeconds = 600;
const exchangeTimeoutMs = 20_000;
const scopePattern = /^[\w.:/-]+$/;
const clientFieldNames = ["clientId", "clientSecret"];
const assumedLifetimeMs = 60 * 60_000;

export function oauthRedirectUri() {
  return new URL(`${cookiePath}/callback`, env.BETTER_AUTH_URL).toString();
}

function isSecure() {
  return env.BETTER_AUTH_URL.startsWith("https:");
}

function scopesOf(oauth: OAuthDefinition, customScopes: string | undefined) {
  const custom = (customScopes ?? "").split(/[\s,]+/).filter(Boolean);
  if (customScopes !== undefined && custom.length === 0) {
    throw new Error("Enter at least one scope, or switch back to the default scopes.");
  }
  const bad = custom.find((scope) => !scopePattern.test(scope));
  if (bad) throw new Error(`${bad} is not a valid scope.`);
  return [
    ...new Set([
      ...(customScopes === undefined ? oauth.defaultScopes : custom),
      ...oauth.requiredScopes,
    ]),
  ];
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function base64url(bytes: Buffer) {
  return bytes.toString("base64url");
}

async function importedCredentials(
  userId: string,
  projectId: string,
  plugin: string,
  type: string,
  sourceId: string,
) {
  const source = await findOwnedPlugin(userId, sourceId);
  const sourceOAuth = installOf(source.plugin, source.type)?.oauth;
  const targetOAuth = installOf(plugin, type)?.oauth;
  const sameProvider =
    sourceOAuth &&
    targetOAuth &&
    typeof sourceOAuth.authorizeUrl === "string" &&
    sourceOAuth.authorizeUrl === targetOAuth.authorizeUrl &&
    sourceOAuth.tokenUrl === targetOAuth.tokenUrl;
  if (source.projectId !== projectId || !sameProvider || source.managedClient) {
    throw new Error("That plugin's credentials can't be used here.");
  }
  const clientId = source.values.clientId?.trim() ?? "";
  const clientSecret = source.values.clientSecret?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error("That plugin has no client ID and client secret to import.");
  }
  return { clientId, clientSecret };
}

export async function beginPluginOAuth(userId: string, input: StartPluginOAuthInput) {
  let projectId: string;
  let installedPluginId: string | null = null;
  let plugin: string;
  let type: string;
  let name: string;
  let values: InstallValues;
  let managedClient: string | null = null;
  if ("installedPluginId" in input) {
    const found = await findOwnedPlugin(userId, input.installedPluginId);
    managedClient = found.managedClient;
    projectId = found.projectId;
    installedPluginId = found.id;
    plugin = found.plugin;
    type = found.type;
    name = found.name;
    values = found.values;
  } else {
    const owner = await ownedProject(userId, input.projectId);
    projectId = owner.id;
    plugin = input.plugin;
    type = input.type;
    name = input.name;
    if (input.useManagedClient) {
      managedClient = installOf(plugin, type)?.oauth?.managedClient ?? null;
      if (!managedClientOf(managedClient)) {
        throw new Error("Quick connect is not set up for this plugin on this server.");
      }
    }
    const imported = managedClient
      ? managedClientOf(managedClient)
      : input.importFrom
        ? await importedCredentials(userId, projectId, plugin, type, input.importFrom)
        : {};
    values = startValuesOf(plugin, type, { ...input.values, ...imported });
    await assertPluginNameFree(projectId, name);
  }
  const definition = installOf(plugin, type);
  const oauth = definition?.oauth;
  if (!definition || !oauth) throw new Error("That kind of plugin does not sign in through OAuth.");
  const clientId = values.clientId?.trim() ?? "";
  const clientSecret = values.clientSecret?.trim() ?? "";
  if (managedClient && !clientId) {
    throw new Error(
      "Quick connect is no longer set up on this server. Remove this plugin and add it again with your own client.",
    );
  }
  if (!clientId) throw new Error("Enter the client ID.");
  if (!clientSecret && !oauth.storesAccessToken) {
    throw new Error("Enter the client ID and the client secret.");
  }
  const issue = definition.validate?.(values);
  if (issue) throw new Error(issue);
  const kept: InstallValues = {};
  for (const field of definition.fields) {
    const value = values[field.name];
    if (value && !clientFieldNames.includes(field.name)) kept[field.name] = value;
  }

  const scopes = scopesOf(oauth, managedClient ? undefined : input.customScopes);
  const verifier = base64url(randomBytes(32));
  const pending: Pending = {
    nonce: base64url(randomBytes(24)),
    userId,
    projectId,
    installedPluginId,
    plugin,
    type,
    name,
    managedClient,
    clientId: managedClient ? "" : clientId,
    clientSecret: managedClient ? "" : clientSecret,
    kept,
    scopes,
    verifier,
    expiresAt: Date.now() + pendingLifetimeSeconds * 1000,
    returnTo: sameOriginReturnPath(input.returnTo),
  };
  setCookie(cookieName, encryptSecret(JSON.stringify(pending)), {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(),
    path: cookiePath,
    maxAge: pendingLifetimeSeconds,
  });

  const url = new URL(oauthEndpointOf(oauth.authorizeUrl, values));
  const params = {
    client_id: clientId,
    redirect_uri: oauthRedirectUri(),
    response_type: "code",
    ...(scopes.length > 0 ? { scope: scopes.join(" ") } : {}),
    state: pending.nonce,
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    ...oauth.authorizeParams,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return { url: url.toString() };
}

function cookieOf(request: Request) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === cookieName) return rest.join("=");
  }
  return null;
}

function pendingOf(request: Request, nonce: string | null): Pending | null {
  const raw = cookieOf(request);
  if (!raw) return null;
  try {
    const pending = JSON.parse(decryptSecret(raw)) as Pending;
    if (pending.expiresAt < Date.now() || !nonce || pending.nonce !== nonce) return null;
    return pending;
  } catch {
    return null;
  }
}

function redirect(location: string) {
  const clear = `${cookieName}=; Path=${cookiePath}; Max-Age=0; HttpOnly; SameSite=Lax${isSecure() ? "; Secure" : ""}`;
  return new Response(null, {
    status: 302,
    headers: { Location: new URL(location, env.BETTER_AUTH_URL).toString(), "Set-Cookie": clear },
  });
}

async function pluginsPageOf(projectId: string) {
  const [found] = await db
    .select({ slug: project.slug })
    .from(project)
    .where(eq(project.id, projectId));
  return found ? `/p/${found.slug}/plugins` : "/";
}

function clientOf(pending: Pending) {
  if (!pending.managedClient) {
    return { clientId: pending.clientId, clientSecret: pending.clientSecret };
  }
  const client = managedClientOf(pending.managedClient);
  if (!client) throw new Error("Quick connect is not set up on this server.");
  return client;
}

function tokenRequestOf(oauth: OAuthDefinition, pending: Pending, code: string) {
  const { clientId, clientSecret } = clientOf(pending);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: oauthRedirectUri(),
    code_verifier: pending.verifier,
  });
  if (oauth.clientAuth?.(pending.kept) === "header") {
    const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
    headers.Authorization = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
  } else {
    body.set("client_id", clientId);
    if (clientSecret) body.set("client_secret", clientSecret);
  }
  return { headers, body: body.toString() };
}

async function exchangeCode(pending: Pending, code: string) {
  const definition = installOf(pending.plugin, pending.type);
  const oauth = definition?.oauth;
  if (!definition || !oauth) throw new Error("That kind of plugin does not sign in through OAuth.");
  const provider = oauthProviderOf(oauth);
  const signal = AbortSignal.timeout(exchangeTimeoutMs);
  const tokenUrl = oauthEndpointOf(oauth.tokenUrl, pending.kept);
  const target = {
    pluginName: definition.plugin.name,
    hosts: definition.plugin.hosts,
    net: definition.plugin.net,
    limits: engineLimits(),
    signal,
  };
  const http = createPluginHttp(target);
  const response = await http.request({
    method: "POST",
    url: tokenUrl,
    ...tokenRequestOf(oauth, pending, code),
    failOnErrorStatus: false,
    sameOrigin: oauth.storesAccessToken,
  });
  const body =
    typeof response.body === "object" && response.body !== null && !Array.isArray(response.body)
      ? response.body
      : {};
  if (response.status >= 400) {
    const detail = typeof body.error_description === "string" ? ` ${body.error_description}` : "";
    throw new Error(`${provider} did not accept the connection.${detail}`);
  }
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
  const scopes =
    typeof body.scope === "string" && !oauth.storesRequestedScopes
      ? body.scope
      : pending.scopes.join(" ");
  const client: InstallValues = pending.managedClient
    ? managedClientValues(pending.managedClient)
    : {
        clientId: pending.clientId,
        ...(pending.clientSecret ? { clientSecret: pending.clientSecret } : {}),
      };
  let values: InstallValues;
  if (oauth.storesAccessToken) {
    if (typeof body.access_token !== "string" || !body.access_token) {
      throw new Error("The token URL did not return an access token.");
    }
    const seconds = Number(body.expires_in);
    const lifetimeMs =
      Number.isFinite(seconds) && seconds > 0
        ? seconds * 1000
        : refreshToken
          ? assumedLifetimeMs
          : null;
    values = {
      ...pending.kept,
      ...client,
      accessToken: body.access_token,
      ...(refreshToken ? { refreshToken } : {}),
      ...(lifetimeMs ? { expiresAt: new Date(Date.now() + lifetimeMs).toISOString() } : {}),
      scopes,
    };
  } else {
    if (!refreshToken) {
      throw new Error(
        oauth.missingRefreshTokenHelp ??
          "Google did not return a refresh token. Remove this app at myaccount.google.com/permissions, then connect again.",
      );
    }
    values = { ...client, refreshToken, scopes };
  }
  const account = await oauth.account({
    values: withManagedClient(values),
    http,
    net: createPluginNet(target),
    postgres: createPluginPostgres(target),
    mysql: createPluginMysql(target),
    signal,
  });
  return { ...values, account };
}

export async function finishPluginOAuth(request: Request) {
  const query = new URL(request.url).searchParams;
  const pending = pendingOf(request, query.get("state"));
  if (!pending) {
    return redirect("/?oauthError=The+connection+expired.+Start+again+from+Plugins.");
  }
  const fallback = await pluginsPageOf(pending.projectId);
  const page = sameOriginReturnPath(pending.returnTo) ?? fallback;
  const fail = (message: string) =>
    redirect(
      withReturnQuery(page, { oauthError: message }) ??
        `${fallback}?oauthError=${encodeURIComponent(message)}`,
    );

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== pending.userId) {
    return fail("You were signed out or signed in as someone else. Start again from Plugins.");
  }
  const oauth = installOf(pending.plugin, pending.type)?.oauth;
  const provider = oauth ? oauthProviderOf(oauth) : "Google";
  const denied = query.get("error");
  if (denied) {
    return fail(
      denied === "access_denied"
        ? `${provider} access was not allowed, so nothing was added.`
        : `${provider} stopped the connection: ${query.get("error_description") ?? denied}.`,
    );
  }
  const code = query.get("code");
  if (!code) return fail(`${provider} did not send back a code. Start again from Plugins.`);

  try {
    const values = await exchangeCode(pending, code);
    if (pending.installedPluginId) await findOwnedPlugin(pending.userId, pending.installedPluginId);
    else await ownedProject(pending.userId, pending.projectId);
    const saved = await saveConnectedPlugin({
      projectId: pending.projectId,
      installedPluginId: pending.installedPluginId,
      plugin: pending.plugin,
      type: pending.type,
      name: pending.name,
      values,
    });
    const successQuery: Record<string, string> = pending.returnTo
      ? { connectedInstall: saved.id }
      : { connected: pending.name };
    return redirect(
      withReturnQuery(page, successQuery) ??
        `${fallback}?connected=${encodeURIComponent(pending.name)}`,
    );
  } catch (error) {
    return fail(messageOf(error));
  }
}
