import { DangerTriangleIcon as DangerTriangleBoldIcon } from "@solar-icons/react/bold/danger-triangle";
import { PlugCircleIcon as PlugCircleBoldIcon } from "@solar-icons/react/bold/plug-circle";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useRef, useTransition } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { toast } from "~/components/ui/toast";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { authClient } from "~/lib/auth/client";
import { getSession } from "~/lib/auth/functions";
import { oauthLoginRedirect } from "~/lib/auth/oauth-query";
import { getConsentClient } from "~/lib/mcp/functions";
import { isMcpScope, mcpScopeDetails } from "~/lib/mcp/scopes";
import type { McpScope } from "~/lib/mcp/scopes";

type ConsentSearch = { client_id?: string; scope?: string };

export const Route = createFileRoute("/oauth/consent")({
  validateSearch: (search: Record<string, unknown>): ConsentSearch => ({
    client_id: typeof search.client_id === "string" ? search.client_id : undefined,
    scope: typeof search.scope === "string" ? search.scope : undefined,
  }),
  loaderDeps: ({ search }) => search,
  beforeLoad: async () => {
    const session = await getSession();
    if (!session) throw oauthLoginRedirect() ?? redirect({ to: "/login" });
    return { email: session.user.email };
  },
  loader: async ({ deps, context }) => {
    const requested = (deps.scope ?? "").split(" ").filter(Boolean);
    const client = deps.client_id
      ? await getConsentClient({ data: { clientId: deps.client_id } })
      : null;
    return { client, requested, email: context.email };
  },
  component: Consent,
});

function Consent() {
  const { client, requested, email } = Route.useLoaderData();
  const [pending, startTransition] = useTransition();
  const mcpRequested = requested.filter(isMcpScope);
  const otherRequested = requested.filter((scope) => !isMcpScope(scope));
  const chosen = useRef(
    new Set<McpScope>(mcpRequested.filter((scope) => scope !== "chainos:share")),
  );
  const appName = client?.name || "An app";

  function decide(accept: boolean) {
    startTransition(async () => {
      const scope = [...otherRequested, ...chosen.current].join(" ");
      const { data, error } = await authClient.$fetch<{ url?: string }>("/oauth2/consent", {
        method: "POST",
        body: accept ? { accept, scope } : { accept },
      });
      if (error || !data?.url) {
        toast.add({
          type: "error",
          title: "Couldn’t finish connecting",
          description: error?.message ?? "Start the connection again from the app.",
        });
        return;
      }
      window.location.href = data.url;
    });
  }

  if (!client) {
    return (
      <ConsentFrame>
        <Tray>
          <TrayHeader>
            <DangerTriangleBoldIcon />
            <TrayTitle>This connection request isn’t valid</TrayTitle>
            <TrayDescription>Start connecting again from the app you were using.</TrayDescription>
          </TrayHeader>
        </Tray>
      </ConsentFrame>
    );
  }

  return (
    <ConsentFrame>
      <div className="flex flex-col gap-1 text-center">
        <h1 className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
          Connect {appName} to Chainos
        </h1>
        <p className="text-fg-muted text-[13px]/5 font-medium tracking-[-0.005em]">
          Signed in as {email}. It will be able to act on every project in your account.
        </p>
      </div>
      <Tray>
        <TrayHeader>
          <PlugCircleBoldIcon />
          <TrayTitle>{appName} is asking to</TrayTitle>
          <TrayDescription>Untick what you don’t want to allow</TrayDescription>
        </TrayHeader>
        <TrayPanel>
          {mcpRequested.map((scope) => {
            const detail = mcpScopeDetails[scope];
            const required = scope === "chainos:read";
            return (
              <TrayRow key={scope} className="flex-row items-start gap-3">
                <Checkbox
                  id={`scope-${scope}`}
                  defaultChecked={scope !== "chainos:share"}
                  disabled={required}
                  className="mt-0.5"
                  onCheckedChange={(checked) => {
                    if (checked) chosen.current.add(scope);
                    else chosen.current.delete(scope);
                  }}
                />
                <label htmlFor={`scope-${scope}`} className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-fg-primary text-[13px]/5 font-medium">
                    {detail.title}
                    {required && <span className="text-fg-tertiary font-normal"> · required</span>}
                  </span>
                  <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                    {detail.description}
                  </span>
                </label>
              </TrayRow>
            );
          })}
          <TrayFooter className="flex-col items-stretch gap-2">
            <Button disabled={pending} onClick={() => decide(true)}>
              Allow
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => decide(false)}>
              Deny
            </Button>
          </TrayFooter>
        </TrayPanel>
      </Tray>
      <p className="text-fg-tertiary text-center text-[12.5px]/[18px] tracking-[-0.005em]">
        The app’s name is provided by the app itself. After you allow it, you’ll be sent back to{" "}
        {client.redirectHosts.join(", ") || "the app"}. You can disconnect it any time in Settings.
      </p>
    </ConsentFrame>
  );
}

function ConsentFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-surface-main flex min-h-svh flex-col items-center justify-center p-8">
      <div className="flex w-full max-w-[400px] flex-col gap-5">{children}</div>
    </div>
  );
}
