import { Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PageHeader } from "~/components/app/page";
import { PendingOutlet } from "~/components/app/pending-outlet";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/(app)/_shell/settings")({
  component: SettingsLayout,
  pendingComponent: SettingsPending,
});

const tabs = [
  { value: "general", label: "General", to: "/settings" },
  { value: "account", label: "Account", to: "/settings/account" },
  { value: "api-keys", label: "API keys", to: "/settings/api-keys" },
  { value: "billing", label: "Billing", to: "/settings/billing" },
  { value: "trash", label: "Trash", to: "/settings/trash" },
] as const;

function SettingsFrame({ children }: { children: ReactNode }) {
  const navigate = Route.useNavigate();
  const { billing } = Route.useRouteContext();
  const visibleTabs = tabs.filter((tab) => tab.value !== "billing" || billing.enabled);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const section = pathname.replace(/\/$/, "").split("/")[2];
  const active = visibleTabs.find((tab) => tab.value === section) ?? visibleTabs[0];

  return (
    <>
      <PageHeader title="Settings" />
      <Tabs
        value={active.value}
        onValueChange={(value) => {
          const next = visibleTabs.find((tab) => tab.value === value);
          if (next) {
            void navigate({ to: next.to });
          }
        }}
        className="mx-auto w-full max-w-[1120px] px-5 pt-1"
      >
        <TabsList variant="line">
          {visibleTabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {children}
    </>
  );
}

function SettingsLayout() {
  return (
    <SettingsFrame>
      <Outlet />
    </SettingsFrame>
  );
}

function SettingsPending() {
  return (
    <SettingsFrame>
      <PendingOutlet from={Route.id} />
    </SettingsFrame>
  );
}
