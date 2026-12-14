import { Outlet, useRoute, useRouter } from "@hamur/adapter-react";

import { PageHeader } from "#app/components/app/page";
import { Tabs, TabsList, TabsTrigger } from "#app/components/ui/tabs";

const tabs = [
  { value: "general", label: "General", to: "/settings" },
  { value: "trash", label: "Trash", to: "/settings/trash" },
] as const;

export default function SettingsLayout() {
  const router = useRouter();
  const pathname = useRoute().path;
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
            void router.navigate(next.to);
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
      <Outlet />
    </>
  );
}
