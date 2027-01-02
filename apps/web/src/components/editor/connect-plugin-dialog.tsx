import { plugins } from "@repo/engine/registry";
import type { SetupNode } from "@repo/engine/setup";
import { useEffect, useState } from "react";

import { InstallPluginDialog } from "~/components/app/install-plugin-dialog";
import type { InstalledPluginResult } from "~/components/app/install-plugin-dialog";
import { notifyError } from "~/components/app/notify";
import { getManagedClients, getPluginRedirectUri, listPlugins } from "~/lib/plugins/functions";

type PluginRow = Awaited<ReturnType<typeof listPlugins>>[number];

export function ConnectPluginDialog({
  projectId,
  pluginId,
  installType,
  returnTo,
  nodes,
  open,
  onOpenChange,
  onInstalled,
}: {
  projectId: string;
  pluginId: string;
  installType: string;
  returnTo: string;
  nodes: SetupNode[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInstalled: (installed: InstalledPluginResult) => void;
}) {
  const plugin = plugins.find((item) => item.id === pluginId) ?? null;
  const [installedPlugins, setInstalledPlugins] = useState<PluginRow[]>([]);
  const [redirectUri, setRedirectUri] = useState<string | null>(null);
  const [managedClients, setManagedClients] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let ignored = false;
    Promise.all([listPlugins({ data: { projectId } }), getPluginRedirectUri(), getManagedClients()])
      .then(([rows, uri, clients]) => {
        if (ignored) return;
        setInstalledPlugins(rows);
        setManagedClients(clients);
        setRedirectUri(uri);
      })
      .catch((error) => {
        if (!ignored) notifyError("Couldn’t load plugins", error);
      });
    return () => {
      ignored = true;
    };
  }, [open, projectId]);

  if (!plugin || redirectUri === null) return null;

  return (
    <InstallPluginDialog
      projectId={projectId}
      plugin={plugin}
      installedPlugins={installedPlugins}
      takenNames={installedPlugins.map((item) => item.name)}
      redirectUri={redirectUri}
      managedClients={managedClients}
      open={open}
      onOpenChange={onOpenChange}
      initialType={installType}
      onInstalled={onInstalled}
      returnTo={returnTo}
      nodes={nodes}
    />
  );
}
