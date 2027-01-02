import { installOf, installs, plugins } from "@repo/engine/registry";
import type { RegisteredPlugin } from "@repo/engine/registry";
import { PlugCircleIcon as PlugCircleBoldIcon } from "@solar-icons/react/bold/plug-circle";
import { AddIcon } from "@solar-icons/react/outline/add";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { PulseIcon } from "@solar-icons/react/outline/pulse";
import { RefreshIcon } from "@solar-icons/react/outline/refresh";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, useTransition } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { EditPluginDialog } from "~/components/app/edit-plugin-dialog";
import { InstallPluginDialog } from "~/components/app/install-plugin-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { PluginLogo } from "~/components/app/plugin-logo";
import { ReconnectPluginDialog } from "~/components/app/reconnect-plugin-dialog";
import { RenamePluginDialog } from "~/components/app/rename-plugin-dialog";
import { TimeAgo } from "~/components/app/time-ago";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import {
  deletePlugin,
  getManagedClients,
  getPluginRedirectUri,
  listPlugins,
  testPlugin,
} from "~/lib/plugins/functions";
import { getProject } from "~/lib/projects/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

const catalog = plugins.filter(
  (plugin) => !plugin.isCore && installs.some((item) => item.plugin.id === plugin.id),
);

type PluginsSearch = { connected?: string; oauthError?: string };

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/plugins")({
  validateSearch: (search: Record<string, unknown>): PluginsSearch => ({
    connected: typeof search.connected === "string" ? search.connected : undefined,
    oauthError: typeof search.oauthError === "string" ? search.oauthError : undefined,
  }),
  loader: ({ params, parentMatchPromise }) =>
    streamed(async () => {
      const project =
        (await parentMatchPromise).loaderData ??
        (await getProject({ data: { slug: params.projectSlug } }));
      const [installedPlugins, redirectUri, managedClients] = await Promise.all([
        listPlugins({ data: { projectId: project.id } }),
        getPluginRedirectUri(),
        getManagedClients(),
      ]);
      return { installedPlugins, redirectUri, managedClients };
    }),
  component: ProjectPlugins,
  pendingComponent: ProjectPluginsPending,
});

type PluginRow = Awaited<ReturnType<typeof listPlugins>>[number];

const listFormat = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

function listOf(names: string[]) {
  return listFormat.format(names);
}

function RemoveButton({ installed }: { installed: PluginRow }) {
  const router = useRouter();
  const trigger = (
    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${installed.name}`}>
      <TrashBinTrashIcon />
    </Button>
  );

  async function remove() {
    try {
      await deletePlugin({ data: { installedPluginId: installed.id } });
      await router.invalidate();
      notifySuccess(`Removed ${installed.name}`);
    } catch (error) {
      await router.invalidate();
      notifyError(`Couldn’t remove ${installed.name}`, error);
    }
  }

  if (installed.usedBy.length > 0) {
    return (
      <Dialog>
        <DialogTrigger render={trigger} />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{installed.name} is still in use</DialogTitle>
            <DialogDescription>
              {listOf(installed.usedBy)} {installed.usedBy.length === 1 ? "uses" : "use"} its nodes.
              Remove those nodes, and publish again if the workflow is published, then remove the
              plugin.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Got it</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      trigger={trigger}
      title={`Remove ${installed.name}?`}
      description="No workflow uses it. Its saved values are deleted and can’t be recovered."
      confirmLabel="Remove plugin"
      cancelLabel="Keep plugin"
      onConfirm={remove}
    />
  );
}

function InstalledItem({ installed }: { installed: PluginRow }) {
  const [testing, startTest] = useTransition();
  const definition = installOf(installed.plugin, installed.type);

  function test() {
    startTest(async () => {
      try {
        const result = await testPlugin({ data: { installedPluginId: installed.id } });
        if (result.ok) notifySuccess(`${installed.name} works`, result.message);
        else notifyError(`${installed.name} failed the test`, new Error(result.message));
      } catch (error) {
        notifyError("Couldn’t test the plugin", error);
      }
    });
  }

  return (
    <TrayRow className="flex-row items-center gap-3 py-3">
      <PluginLogo plugin={definition?.plugin ?? null} />
      <div className="flex min-w-0 grow flex-col">
        <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
          {installed.name}
        </span>
        <span className="text-fg-tertiary truncate text-[12.5px]/[18px]">
          {definition
            ? `${definition.label} · ${definition.plugin.name}`
            : `${installed.plugin}.${installed.type} is not available`}
          {installed.account ? ` · ${installed.account}` : ""}
          {installed.managed ? " · Quick connect" : ""}
          {" · Updated "}
          <TimeAgo timestamp={installed.updatedAt} />
        </span>
      </div>
      {definition?.test ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Test ${installed.name}`}
          disabled={testing}
          onClick={test}
        >
          <PulseIcon />
        </Button>
      ) : null}
      {installed.isOAuth ? (
        <>
          <ReconnectPluginDialog
            installed={installed}
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={`Reconnect ${installed.name}`}>
                <RefreshIcon />
              </Button>
            }
          />
          <RenamePluginDialog
            installed={installed}
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={`Rename ${installed.name}`}>
                <PenIcon />
              </Button>
            }
          />
        </>
      ) : (
        <EditPluginDialog
          installed={installed}
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${installed.name}`}>
              <PenIcon />
            </Button>
          }
        />
      )}
      <RemoveButton installed={installed} />
    </TrayRow>
  );
}

function PluginCard({
  plugin,
  installedCount,
  disabled,
  onAdd,
}: {
  plugin: RegisteredPlugin;
  installedCount: number;
  disabled: boolean;
  onAdd: () => void;
}) {
  return (
    <Card size="sm" className="flex-row items-start gap-3 px-3.5">
      <PluginLogo plugin={plugin} className="size-9 rounded-[9px]" />
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {plugin.name}
          </span>
          {installedCount > 0 ? <Badge variant="success">Installed</Badge> : null}
        </div>
        <p className="text-fg-tertiary line-clamp-2 text-[12.5px]/[18px] tracking-[-0.005em]">
          {plugin.description}
        </p>
      </div>
      <Button
        variant="secondary"
        size="icon-sm"
        aria-label={`Add ${plugin.name}`}
        disabled={disabled}
        onClick={onAdd}
      >
        <AddIcon />
      </Button>
    </Card>
  );
}

function Catalog({
  project,
  installedPlugins = [],
  redirectUri,
  managedClients = [],
}: {
  project?: { id: string };
  installedPlugins?: PluginRow[];
  redirectUri?: string;
  managedClients?: string[];
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<RegisteredPlugin | null>(null);
  const [open, setOpen] = useState(false);
  const query = search.trim().toLowerCase();
  const matches = catalog.filter((plugin) =>
    `${plugin.name} ${plugin.description}`.toLowerCase().includes(query),
  );

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 grow flex-col">
          <h2 className="text-fg-primary text-[14px]/5 font-medium tracking-[-0.01em]">Plugins</h2>
          <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
            Add a plugin to use its nodes in this project’s workflows.
          </p>
        </div>
        <InputGroup className="w-full sm:w-64">
          <InputGroupAddon>
            <MagnifierIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search plugins"
            placeholder="Search plugins"
            value={search}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </div>
      {matches.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {matches.map((plugin) => (
            <PluginCard
              key={plugin.id}
              plugin={plugin}
              installedCount={installedPlugins.filter((item) => item.plugin === plugin.id).length}
              disabled={!project || redirectUri === undefined}
              onAdd={() => {
                setPicked(plugin);
                setOpen(true);
              }}
            />
          ))}
        </div>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MagnifierIcon />
            </EmptyMedia>
            <EmptyTitle>No plugin matches “{search.trim()}”</EmptyTitle>
            <EmptyDescription>Try a shorter search, or the name of the service.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {picked && project && redirectUri !== undefined ? (
        <InstallPluginDialog
          key={picked.id}
          projectId={project.id}
          plugin={picked}
          installedPlugins={installedPlugins}
          takenNames={installedPlugins.map((item) => item.name)}
          redirectUri={redirectUri}
          managedClients={managedClients}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </section>
  );
}

function ProjectPlugins() {
  const { installedPlugins, redirectUri, managedClients } = useStreamed(Route.useLoaderData());
  const { connected, oauthError } = Route.useSearch();
  const project = projectRoute.useLoaderData();
  const navigate = useNavigate();

  useEffect(() => {
    if (!connected && !oauthError) return;
    if (connected)
      notifySuccess(
        `Connected ${connected}`,
        "Its nodes are now available in this project’s workflows.",
      );
    if (oauthError) notifyError("Couldn’t connect the plugin", new Error(oauthError));
    void navigate({ to: ".", search: {}, replace: true });
  }, [connected, oauthError, navigate]);

  if (catalog.length === 0 && installedPlugins.length === 0) {
    return (
      <PageBody>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PlugCircleBoldIcon />
            </EmptyMedia>
            <EmptyTitle>No plugins yet</EmptyTitle>
            <EmptyDescription>This app has no plugins to add.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </PageBody>
    );
  }

  return (
    <PageBody>
      {installedPlugins.length > 0 ? (
        <Tray>
          <TrayHeader>
            <PlugCircleBoldIcon />
            <TrayTitle>Installed</TrayTitle>
            <TrayDescription>
              Their nodes are available in this project’s workflows.
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {installedPlugins.map((installed) => (
              <InstalledItem key={installed.id} installed={installed} />
            ))}
          </TrayPanel>
        </Tray>
      ) : null}
      <Catalog
        project={project}
        installedPlugins={installedPlugins}
        redirectUri={redirectUri}
        managedClients={managedClients}
      />
    </PageBody>
  );
}

function ProjectPluginsPending() {
  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <PlugCircleBoldIcon />
          <TrayTitle>Installed</TrayTitle>
          <TrayDescription>Their nodes are available in this project’s workflows.</TrayDescription>
        </TrayHeader>
        <TrayPanel>
          {["w-28", "w-36"].map((width) => (
            <TrayRow key={width} className="flex-row items-center gap-3 py-3">
              <Skeleton className="size-8 shrink-0 rounded-[8px]" />
              <div className="flex min-w-0 grow flex-col">
                <Skeleton className={`my-1 h-3 ${width}`} />
                <Skeleton className="my-[3px] h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="size-7" />
              <Skeleton className="size-7" />
              <Skeleton className="size-7" />
            </TrayRow>
          ))}
        </TrayPanel>
      </Tray>
      <Catalog />
    </PageBody>
  );
}
