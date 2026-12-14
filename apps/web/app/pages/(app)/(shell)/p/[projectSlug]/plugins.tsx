import { useAsyncData, useRoute, useRouter } from "@hamur/adapter-react";
import {
  MagnifyingGlassIcon,
  ArrowsClockwiseIcon,
  PencilSimpleIcon,
  PlugsConnectedIcon,
  PlusIcon,
  PulseIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { installOf, installs, plugins } from "@repo/engine/registry";
import type { RegisteredPlugin } from "@repo/engine/registry";
import { useEffect, useState, useTransition } from "react";

import { ConfirmDialog } from "#app/components/app/confirm-dialog";
import { InstallPluginDialog } from "#app/components/app/install-plugin-dialog";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { PluginLogo } from "#app/components/app/plugin-logo";
import { ReconnectPluginDialog } from "#app/components/app/reconnect-plugin-dialog";
import { RenamePluginDialog } from "#app/components/app/rename-plugin-dialog";
import { TimeAgo } from "#app/components/app/time-ago";
import { Badge } from "#app/components/ui/badge";
import { Button } from "#app/components/ui/button";
import { Card } from "#app/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#app/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#app/components/ui/input-group";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { useProject } from "#app/hooks/use-project";
import { deletePlugin, getPluginRedirectUri, listPlugins, testPlugin } from "#server";

const catalog = plugins.filter(
  (plugin) => !plugin.isCore && installs.some((item) => item.plugin.id === plugin.id),
);

type PluginRow = Awaited<ReturnType<typeof listPlugins>>[number];

function listOf(names: string[]) {
  return new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(names);
}

function RemoveButton({ installed }: { installed: PluginRow }) {
  const router = useRouter();
  const trigger = (
    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${installed.name}`}>
      <TrashIcon />
    </Button>
  );

  async function remove() {
    try {
      await deletePlugin({ installedPluginId: installed.id });
      await router.refresh();
      notifySuccess(`Removed ${installed.name}`);
    } catch (error) {
      await router.refresh();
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
        const result = await testPlugin({ installedPluginId: installed.id });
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
        <ReconnectPluginDialog
          installed={installed}
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={`Reconnect ${installed.name}`}>
              <ArrowsClockwiseIcon />
            </Button>
          }
        />
      ) : null}
      <RenamePluginDialog
        installed={installed}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Rename ${installed.name}`}>
            <PencilSimpleIcon />
          </Button>
        }
      />
      <RemoveButton installed={installed} />
    </TrayRow>
  );
}

function PluginCard({
  plugin,
  installedCount,
  onAdd,
}: {
  plugin: RegisteredPlugin;
  installedCount: number;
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
      <Button variant="secondary" size="icon-sm" aria-label={`Add ${plugin.name}`} onClick={onAdd}>
        <PlusIcon />
      </Button>
    </Card>
  );
}

function Catalog({
  project,
  installedPlugins,
  redirectUri,
}: {
  project: { id: string };
  installedPlugins: PluginRow[];
  redirectUri: string;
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
            <MagnifyingGlassIcon />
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
              <MagnifyingGlassIcon />
            </EmptyMedia>
            <EmptyTitle>No plugin matches “{search.trim()}”</EmptyTitle>
            <EmptyDescription>Try a shorter search, or the name of the service.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {picked ? (
        <InstallPluginDialog
          key={picked.id}
          projectId={project.id}
          plugin={picked}
          takenNames={installedPlugins.map((item) => item.name)}
          redirectUri={redirectUri}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </section>
  );
}

export default function ProjectPlugins() {
  const project = useProject();
  const installedPlugins = useLoaded(useAsyncData(listPlugins, () => ({ projectId: project.id })));
  const redirectUri = useLoaded(useAsyncData(getPluginRedirectUri));
  const route = useRoute();
  const router = useRouter();
  const connected = typeof route.query.connected === "string" ? route.query.connected : undefined;
  const oauthError =
    typeof route.query.oauthError === "string" ? route.query.oauthError : undefined;

  useEffect(() => {
    if (!connected && !oauthError) return;
    if (connected)
      notifySuccess(
        `Connected ${connected}`,
        "Its nodes are now available in this project’s workflows.",
      );
    if (oauthError) notifyError("Couldn’t connect the plugin", new Error(oauthError));
    void router.navigate(route.path, { replace: true });
  }, [connected, oauthError, router, route.path]);

  if (catalog.length === 0 && installedPlugins.length === 0) {
    return (
      <PageBody>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PlugsConnectedIcon weight="fill" />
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
            <PlugsConnectedIcon weight="fill" />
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
      <Catalog project={project} installedPlugins={installedPlugins} redirectUri={redirectUri} />
    </PageBody>
  );
}
