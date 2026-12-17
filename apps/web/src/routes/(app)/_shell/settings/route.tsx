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
  { value: "trash", label: "Trash", to: "/settings/trash" },
] as const;

function SettingsFrame({ children }: { children: ReactNode }) {
  const navigate = Route.useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const section = pathname.replace(/\/$/, "").split("/")[2];
  const active = tabs.find((tab) => tab.value === section) ?? tabs[0];

  return (
    <>
      <PageHeader title="Settings" />
      <Tabs
        value={active.value}
        onValueChange={(value) => {
          const next = tabs.find((tab) => tab.value === value);
          if (next) {
            void navigate({ to: next.to });
          }
        }}
        className="mx-auto w-full max-w-[1120px] px-5 pt-1"
      >
        <TabsList variant="line">
          {tabs.map((tab) => (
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
