import { installOf } from "@repo/engine/registry";
import { useState, useTransition } from "react";
import type { FormEvent, ReactElement } from "react";

import { notifyError } from "~/components/app/notify";
import { ScopeFields, customScopesOf } from "~/components/app/oauth-connect-fields";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { startPluginOAuth } from "~/lib/plugins/functions";
import { oauthProviderOf } from "~/lib/plugins/oauth-provider";

export function ReconnectPluginDialog({
  installed,
  trigger,
}: {
  installed: {
    id: string;
    name: string;
    plugin: string;
    type: string;
    scopes: string | null;
    managed: boolean;
  };
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const oauth = installOf(installed.plugin, installed.type)?.oauth;
  if (!oauth) return null;
  const provider = oauthProviderOf(oauth);
  const granted = installed.scopes?.split(/\s+/).filter(Boolean) ?? [];
  const isDefault =
    oauth.defaultScopes.every((scope) => granted.includes(scope)) &&
    granted.every(
      (scope) => oauth.defaultScopes.includes(scope) || oauth.requiredScopes.includes(scope),
    );
  const initialScopes = isDefault
    ? null
    : granted.filter((scope) => !oauth.requiredScopes.includes(scope)).join("\n");

  function reconnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customScopes = customScopesOf(event.currentTarget);
    startTransition(async () => {
      try {
        const { url } = await startPluginOAuth({
          data: { installedPluginId: installed.id, customScopes },
        });
        window.location.assign(url);
      } catch (error) {
        notifyError(`Couldn’t reconnect ${installed.name}`, error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={reconnect} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Reconnect {installed.name}</DialogTitle>
            <DialogDescription>
              {installed.managed
                ? `Sign in with ${provider} again to renew access. It keeps using Quick connect, and workflows keep using this plugin.`
                : `Sign in with ${provider} again to renew access or change scopes. It uses the same client ID and client secret, and workflows keep using this plugin.`}
            </DialogDescription>
          </DialogHeader>
          {installed.managed ? null : (
            <ScopeFields
              idPrefix={`reconnect-${installed.id}`}
              defaultScopes={oauth.defaultScopes}
              requiredScopes={oauth.requiredScopes}
              initialScopes={initialScopes}
            />
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              Reconnect with {provider}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
