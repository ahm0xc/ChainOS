import type { NodeType } from "@repo/engine/graph";
import type { NodeCategory } from "@repo/engine/plugins";
import { nodeDefinitions, plugins } from "@repo/engine/registry";
import type { RegisteredNode } from "@repo/engine/registry";
import { BoltIcon as BoltBoldIcon } from "@solar-icons/react/bold/bolt";
import { BoxIcon as BoxBoldIcon } from "@solar-icons/react/bold/box";
import { DatabaseIcon as DatabaseBoldIcon } from "@solar-icons/react/bold/database";
import { GitBranchIcon as GitBranchBoldIcon } from "@solar-icons/react/bold/git-branch";
import type { Icon } from "@solar-icons/react/lib/types";
import { useState } from "react";
import type { ReactNode } from "react";

import { NodeGlyph, PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { ItemGroup, ItemMedia } from "~/components/ui/item";
import { isNodeAvailable } from "~/lib/plugins/availability";
import type { InstalledKind } from "~/lib/plugins/availability";

import {
  countLabel,
  matchesQuery,
  PickerIcon,
  PickerNote,
  PickerPanel,
  PickerRow,
  PickerSection,
} from "./picker-panel";

type NodeGroup = { id: string; name: string; media: ReactNode; nodes: RegisteredNode[] };

const categories: { id: NodeCategory; name: string; Icon: Icon }[] = [
  { id: "action", name: "Actions", Icon: BoxBoldIcon },
  { id: "logic", name: "Logic", Icon: GitBranchBoldIcon },
  { id: "data", name: "Data", Icon: DatabaseBoldIcon },
];

function groupsOf(installedPlugins: InstalledKind[]): NodeGroup[] {
  const available = nodeDefinitions.filter(
    (definition) => !definition.isTrigger && isNodeAvailable(definition.type, installedPlugins),
  );
  const coreGroups = categories.map(({ id, name, Icon }) => ({
    id,
    name,
    media: (
      <PickerIcon>
        <Icon />
      </PickerIcon>
    ),
    nodes: available.filter((definition) => definition.plugin.isCore && definition.category === id),
  }));
  const pluginGroups = plugins
    .filter((plugin) => !plugin.isCore)
    .map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      media: (
        <ItemMedia>
          <PluginLogo plugin={plugin} className="size-[30px] rounded-[7px]" />
        </ItemMedia>
      ),
      nodes: available.filter((definition) => definition.plugin.id === plugin.id),
    }));
  return [...coreGroups, ...pluginGroups].filter((group) => group.nodes.length > 0);
}

export function AddNodePanel({
  installedPlugins,
  onPick,
  onAddTrigger,
  onClose,
}: {
  installedPlugins: InstalledKind[];
  onPick: (type: NodeType) => void;
  onAddTrigger?: () => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);

  const groups = groupsOf(installedPlugins);
  const query = search.trim().toLowerCase();
  const openGroup = query ? undefined : groups.find((group) => group.id === groupId);
  const matchingGroups = groups.filter((group) => matchesQuery(query, group.name));
  const matchingNodes = groups.flatMap((group) =>
    group.nodes
      .filter((definition) =>
        matchesQuery(query, definition.label, definition.description, group.name),
      )
      .map((definition) => ({ definition, group })),
  );

  function openGroupOf(id: string) {
    setSearch("");
    setGroupId(id);
  }

  function groupList(items: NodeGroup[]) {
    return (
      <ItemGroup>
        {items.map((group) => (
          <PickerRow
            key={group.id}
            media={group.media}
            title={group.name}
            description={countLabel(group.nodes.length, "node")}
            opensGroup
            onClick={() => openGroupOf(group.id)}
          />
        ))}
      </ItemGroup>
    );
  }

  function nodeRow(definition: RegisteredNode) {
    return (
      <PickerRow
        key={definition.type}
        media={
          definition.plugin.isCore ? (
            <PickerIcon>
              <NodeGlyph definition={definition} className="size-4" />
            </PickerIcon>
          ) : (
            <ItemMedia>
              <PluginLogo plugin={definition.plugin} className="size-[30px] rounded-[7px]" />
            </ItemMedia>
          )
        }
        title={definition.label}
        description={definition.description}
        onClick={() => onPick(definition.type)}
      />
    );
  }

  return (
    <PickerPanel
      label="Add a node"
      title={openGroup ? openGroup.name : "Add a node"}
      description={
        openGroup
          ? undefined
          : onAddTrigger
            ? "Pick what the workflow does next."
            : "Pick what runs after this step."
      }
      backLabel="Back to all groups"
      onBack={openGroup ? () => setGroupId(null) : undefined}
      onClose={onClose}
      search={search}
      searchPlaceholder="Search nodes"
      onSearchChange={setSearch}
      footer={
        onAddTrigger ? (
          <Button variant="secondary" onClick={onAddTrigger}>
            <BoltBoldIcon data-icon="inline-start" />
            Add another trigger
          </Button>
        ) : undefined
      }
    >
      {query ? (
        matchingGroups.length + matchingNodes.length > 0 ? (
          <>
            {matchingGroups.length > 0 ? (
              <PickerSection heading="Groups">{groupList(matchingGroups)}</PickerSection>
            ) : null}
            {matchingNodes.length > 0 ? (
              <PickerSection heading="Nodes">
                <ItemGroup>{matchingNodes.map(({ definition }) => nodeRow(definition))}</ItemGroup>
              </PickerSection>
            ) : null}
          </>
        ) : (
          <PickerNote>No group or node matches that search.</PickerNote>
        )
      ) : openGroup ? (
        <ItemGroup>{openGroup.nodes.map((definition) => nodeRow(definition))}</ItemGroup>
      ) : (
        groupList(groups)
      )}
    </PickerPanel>
  );
}
