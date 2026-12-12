import { PlusIcon } from "@phosphor-icons/react";
import type { NodeType } from "@repo/engine/graph";
import { nodeDefinitions, plugins } from "@repo/engine/registry";
import type { RegisteredNode, RegisteredPlugin } from "@repo/engine/registry";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { ItemGroup, ItemMedia } from "~/components/ui/item";
import { isNodeAvailable } from "~/lib/plugins/availability";
import type { InstalledKind } from "~/lib/plugins/availability";

import { iconOf } from "./node-icons";
import {
  countLabel,
  matchesQuery,
  PickerIcon,
  PickerNote,
  PickerPanel,
  PickerRow,
  PickerSection,
} from "./picker-panel";

type AppGroup = { plugin: RegisteredPlugin; triggers: RegisteredNode[] };

const triggerDefinitions = nodeDefinitions.filter((definition) => definition.isTrigger);
const coreTriggers = triggerDefinitions.filter((definition) => definition.plugin.isCore);
const appPlugins = plugins.filter(
  (plugin) =>
    !plugin.isCore && triggerDefinitions.some((definition) => definition.plugin.id === plugin.id),
);

function logoOf(plugin: RegisteredPlugin) {
  return (
    <ItemMedia>
      <PluginLogo plugin={plugin} className="size-[30px] rounded-[7px]" />
    </ItemMedia>
  );
}

export function TriggerPanel({
  projectSlug,
  installedPlugins,
  hasManualTrigger,
  onPick,
  onBack,
  onClose,
}: {
  projectSlug: string;
  installedPlugins: InstalledKind[];
  hasManualTrigger: boolean;
  onPick: (type: NodeType) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [pluginId, setPluginId] = useState<string | null>(null);

  const groups: AppGroup[] = appPlugins
    .map((plugin) => ({
      plugin,
      triggers: triggerDefinitions.filter(
        (definition) =>
          definition.plugin.id === plugin.id && isNodeAvailable(definition.type, installedPlugins),
      ),
    }))
    .filter((group) => group.triggers.length > 0);
  const hasMoreApps = groups.length < appPlugins.length;
  const query = search.trim().toLowerCase();
  const openGroup = query ? undefined : groups.find((group) => group.plugin.id === pluginId);
  const matchingGroups = groups.filter((group) =>
    matchesQuery(query, group.plugin.name, group.plugin.description),
  );
  const matchingTriggers = [...coreTriggers, ...groups.flatMap((group) => group.triggers)].filter(
    (definition) =>
      matchesQuery(query, definition.label, definition.description, definition.plugin.name),
  );

  function openPlugin(id: string) {
    setSearch("");
    setPluginId(id);
  }

  function triggerList(triggers: RegisteredNode[]) {
    return (
      <ItemGroup>
        {triggers.map((definition) => {
          const TriggerIcon = iconOf(definition.icon);
          const taken = hasManualTrigger && definition.type === "manual_trigger";
          return (
            <PickerRow
              key={definition.type}
              media={
                definition.plugin.isCore ? (
                  <PickerIcon>
                    <TriggerIcon weight="fill" />
                  </PickerIcon>
                ) : (
                  logoOf(definition.plugin)
                )
              }
              title={definition.label}
              description={taken ? "This workflow already has one." : definition.description}
              disabled={taken}
              onClick={() => onPick(definition.type)}
            />
          );
        })}
      </ItemGroup>
    );
  }

  function appList(items: AppGroup[]) {
    return (
      <ItemGroup>
        {items.map((group) => (
          <PickerRow
            key={group.plugin.id}
            media={logoOf(group.plugin)}
            title={group.plugin.name}
            description={countLabel(group.triggers.length, "trigger")}
            opensGroup
            onClick={() => openPlugin(group.plugin.id)}
          />
        ))}
      </ItemGroup>
    );
  }

  return (
    <PickerPanel
      label="Add a trigger"
      title={openGroup ? openGroup.plugin.name : "Add a trigger"}
      description={openGroup ? undefined : "Pick what starts this workflow."}
      backLabel={openGroup ? "Back to all triggers" : "Back to nodes"}
      onBack={openGroup ? () => setPluginId(null) : onBack}
      onClose={onClose}
      search={search}
      searchPlaceholder="Search apps and triggers"
      onSearchChange={setSearch}
      footer={
        hasMoreApps && !openGroup ? (
          <>
            <p className="text-fg-tertiary text-[12.5px]/[18px]">
              Plugins bring their own triggers, such as an event from an app you use.
            </p>
            <Button
              variant="secondary"
              nativeButton={false}
              render={<Link to="/p/$projectSlug/plugins" params={{ projectSlug }} />}
            >
              Browse plugins
            </Button>
          </>
        ) : undefined
      }
    >
      {query ? (
        matchingGroups.length + matchingTriggers.length > 0 ? (
          <>
            {matchingGroups.length > 0 ? (
              <PickerSection heading="Apps">{appList(matchingGroups)}</PickerSection>
            ) : null}
            {matchingTriggers.length > 0 ? (
              <PickerSection heading="Triggers">{triggerList(matchingTriggers)}</PickerSection>
            ) : null}
          </>
        ) : (
          <PickerNote>No app or trigger matches that search.</PickerNote>
        )
      ) : openGroup ? (
        triggerList(openGroup.triggers)
      ) : (
        <>
          <PickerSection heading="Core">{triggerList(coreTriggers)}</PickerSection>
          <PickerSection heading="Apps">
            {groups.length > 0 ? (
              appList(groups)
            ) : (
              <PickerNote>
                No app triggers yet. Apps show up here once you add a plugin that has one.
              </PickerNote>
            )}
          </PickerSection>
        </>
      )}
    </PickerPanel>
  );
}

export function TriggerPlaceholder({
  disabled,
  onOpen,
}: {
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        className="border-edge-strong bg-surface-card/60 hover:border-brand hover:bg-surface-card focus-visible:outline-ring pointer-events-auto flex w-56 cursor-pointer items-center gap-2.5 rounded-[10px] border border-dashed p-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55"
      >
        <span className="border-edge-tile bg-surface-tile text-fg-secondary shadow-tile flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px]">
          <PlusIcon weight="bold" className="size-4" />
        </span>
        <span className="flex min-w-0 grow flex-col">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            Add a trigger
          </span>
          <span className="text-fg-muted truncate text-[11.5px]/4">Choose how it starts</span>
        </span>
      </button>
    </div>
  );
}
