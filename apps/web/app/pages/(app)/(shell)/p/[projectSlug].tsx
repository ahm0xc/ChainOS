import { Link, Outlet, useRoute, useRouter } from "@hamur/adapter-react";

import { PageHeader } from "#app/components/app/page";
import { Tabs, TabsList, TabsTrigger } from "#app/components/ui/tabs";
import { useProject } from "#app/hooks/use-project";

const tabs = [
  { value: "workflows", label: "Workflows", to: "" },
  { value: "runs", label: "Runs", to: "/runs" },
  { value: "secrets", label: "Secrets", to: "/secrets" },
  { value: "plugins", label: "Plugins", to: "/plugins" },
  { value: "storage", label: "Storage", to: "/storage" },
  { value: "settings", label: "Settings", to: "/settings" },
] as const;

export default function ProjectLayout() {
  const route = useRoute();
  const router = useRouter();
  const project = useProject();
  const pathname = route.path;
  const section = pathname.replace(/\/$/, "").split("/")[3];
  const active = tabs.find((tab) => tab.value === section) ?? tabs[0];

  return (
    <>
      <PageHeader title={project.name} parent={<Link to="/projects">Projects</Link>} />
      <Tabs
        value={active.value}
        onValueChange={(value) => {
          const next = tabs.find((tab) => tab.value === value);
          if (next) {
            void router.navigate(`/p/${project.slug}${next.to}`);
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
