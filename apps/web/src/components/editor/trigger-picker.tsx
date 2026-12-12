import {
  ArrowLeftIcon,
  CaretRightIcon,
  MagnifyingGlassIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import type { NodeType } from "@repo/engine/graph";
import { nodeDefinitions, plugins } from "@repo/engine/registry";
import type { RegisteredNode, RegisteredPlugin } from "@repo/engine/registry";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "~/components/ui/item";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { isNodeAvailable } from "~/lib/plugins/availability";
import type { InstalledKind } from "~/lib/plugins/availability";

import { iconOf } from "./node-icons";

type AppGroup = { plugin: RegisteredPlugin; triggers: RegisteredNode[] };

const triggerDefinitions = nodeDefinitions.filter((definition) => definition.isTrigger);
const coreTriggers = triggerDefinitions.filter((definition) => definition.plugin.isCore);
const appPlugins = plugins.filter(
  (plugin) =>
    !plugin.isCore && triggerDefinitions.some((definition) => definition.plugin.id === plugin.id),
);

function matches(query: string, ...texts: string[]) {
  return texts.some((text) => text.toLowerCase().includes(query));
}

function countLabel(count: number) {
  return count === 1 ? "1 trigger" : `${count} triggers`;
}

function TriggerItem({
  definition,
  disabled,
  onPick,
}: {
  definition: RegisteredNode;
  disabled: boolean;
  onPick: (type: NodeType) => void;
}) {
  const Icon = iconOf(definition.icon);

  return (
    <Item
      size="sm"
      role="listitem"
      render={<button type="button" disabled={disabled} onClick={() => onPick(definition.type)} />}
    >
      {definition.plugin.isCore ? (
        <ItemMedia variant="icon">
          <Icon weight="fill" />
        </ItemMedia>
      ) : (
        <ItemMedia>
          <PluginLogo plugin={definition.plugin} className="size-[30px] rounded-[7px]" />
        </ItemMedia>
      )}
      <ItemContent>
        <ItemTitle>{definition.label}</ItemTitle>
        <ItemDescription>
          {disabled ? "This workflow already has one." : definition.description}
        </ItemDescription>
      </ItemContent>
    </Item>
  );
}

function AppItem({ group, onOpen }: { group: AppGroup; onOpen: (pluginId: string) => void }) {
  return (
    <Item
      size="sm"
      role="listitem"
      render={<button type="button" onClick={() => onOpen(group.plugin.id)} />}
    >
      <ItemMedia>
        <PluginLogo plugin={group.plugin} className="size-[30px] rounded-[7px]" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{group.plugin.name}</ItemTitle>
        <ItemDescription>{countLabel(group.triggers.length)}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <CaretRightIcon className="text-fg-muted size-3.5" />
      </ItemActions>
    </Item>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-fg-muted px-3 text-[12px]/4 font-medium">{heading}</h3>
      {children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-fg-tertiary px-3 py-2 text-[13px]/5">{children}</p>;
}

function TriggerSheetBody({
  projectSlug,
  installedPlugins,
  hasManualTrigger,
  onPick,
  onClose,
}: {
  projectSlug: string;
  installedPlugins: InstalledKind[];
  hasManualTrigger: boolean;
  onPick: (type: NodeType) => void;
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
    matches(query, group.plugin.name, group.plugin.description),
  );
  const matchingTriggers = [...coreTriggers, ...groups.flatMap((group) => group.triggers)].filter(
    (definition) =>
      matches(query, definition.label, definition.description, definition.plugin.name),
  );

  function pick(type: NodeType) {
    onClose();
    onPick(type);
  }

  function openPlugin(id: string) {
    setSearch("");
    setPluginId(id);
  }

  function triggerList(triggers: RegisteredNode[]) {
    return (
      <ItemGroup>
        {triggers.map((definition) => (
          <TriggerItem
            key={definition.type}
            definition={definition}
            disabled={hasManualTrigger && definition.type === "manual_trigger"}
            onPick={pick}
          />
        ))}
      </ItemGroup>
    );
  }

  function appList(items: AppGroup[]) {
    return (
      <ItemGroup>
        {items.map((group) => (
          <AppItem key={group.plugin.id} group={group} onOpen={openPlugin} />
        ))}
      </ItemGroup>
    );
  }

  return (
    <>
      <SheetHeader className="gap-3">
        {openGroup ? (
          <div className="flex items-center gap-2.5 pr-8">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Back to all triggers"
              className="text-fg-tertiary -ml-1.5"
              onClick={() => setPluginId(null)}
            >
              <ArrowLeftIcon />
            </Button>
            <PluginLogo plugin={openGroup.plugin} className="size-7 rounded-[7px]" />
            <div className="flex min-w-0 flex-col">
              <SheetTitle className="truncate">{openGroup.plugin.name}</SheetTitle>
              <SheetDescription>{countLabel(openGroup.triggers.length)}</SheetDescription>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <SheetTitle>Choose a trigger</SheetTitle>
            <SheetDescription>
              Every workflow starts with a trigger. Pick what sets this one off.
            </SheetDescription>
          </div>
        )}
        <InputGroup>
          <InputGroupAddon>
            <MagnifyingGlassIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search apps and triggers"
            placeholder="Search apps and triggers"
            value={search}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </SheetHeader>
      <div className="flex min-h-0 grow flex-col gap-5 overflow-y-auto px-2 pb-5">
        {query ? (
          matchingGroups.length + matchingTriggers.length > 0 ? (
            <>
              {matchingGroups.length > 0 ? (
                <Section heading="Apps">{appList(matchingGroups)}</Section>
              ) : null}
              {matchingTriggers.length > 0 ? (
                <Section heading="Triggers">{triggerList(matchingTriggers)}</Section>
              ) : null}
            </>
          ) : (
            <Note>No app or trigger matches that search.</Note>
          )
        ) : openGroup ? (
          triggerList(openGroup.triggers)
        ) : (
          <>
            <Section heading="Core">{triggerList(coreTriggers)}</Section>
            <Section heading="Apps">
              {groups.length > 0 ? (
                appList(groups)
              ) : (
                <Note>
                  No app triggers yet. Apps show up here once you add a plugin that has one.
                </Note>
              )}
            </Section>
          </>
        )}
      </div>
      {hasMoreApps && !openGroup ? (
        <SheetFooter className="border-edge-row border-t-[0.5px]">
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
        </SheetFooter>
      ) : null}
    </>
  );
}

export function TriggerSheet({
  open,
  onOpenChange,
  projectSlug,
  installedPlugins,
  hasManualTrigger,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectSlug: string;
  installedPlugins: InstalledKind[];
  hasManualTrigger: boolean;
  onPick: (type: NodeType) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <TriggerSheetBody
          projectSlug={projectSlug}
          installedPlugins={installedPlugins}
          hasManualTrigger={hasManualTrigger}
          onPick={onPick}
          onClose={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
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
        aria-haspopup="dialog"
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
