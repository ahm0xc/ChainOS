import type { InstallValues } from "@repo/engine";

import { env } from "~/env";

type ManagedClient = { clientId: string; clientSecret: string };

const managedClientField = "managedClient";

function configuredClients(): Record<string, ManagedClient | null> {
  return {
    google:
      env.PLUGIN_GOOGLE_CLIENT_ID && env.PLUGIN_GOOGLE_CLIENT_SECRET
        ? {
            clientId: env.PLUGIN_GOOGLE_CLIENT_ID,
            clientSecret: env.PLUGIN_GOOGLE_CLIENT_SECRET,
          }
        : null,
  };
}

export function managedClientOf(key: string | null | undefined) {
  return key ? (configuredClients()[key] ?? null) : null;
}

export function managedClientKeys() {
  return Object.entries(configuredClients()).flatMap(([key, client]) => (client ? [key] : []));
}

export function managedClientKeyOf(values: InstallValues) {
  return values[managedClientField] ?? null;
}

export function managedClientValues(key: string): InstallValues {
  return { [managedClientField]: key };
}

// Saved values only name the managed client. The client ID and secret are added here, when the
// values are read, so they never sit in the database and a rotated secret reaches every plugin.
export function withManagedClient(values: InstallValues): InstallValues {
  const key = managedClientKeyOf(values);
  if (!key) return values;
  const rest = Object.fromEntries(
    Object.entries(values).filter(([name]) => name !== managedClientField),
  );
  return { ...rest, ...managedClientOf(key) };
}
