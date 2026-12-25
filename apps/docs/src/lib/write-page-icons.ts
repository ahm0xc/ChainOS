import { rm } from "node:fs/promises";

import { BillListIcon } from "@solar-icons/react/outline/bill-list";
import { BlocksIcon } from "@solar-icons/react/outline/blocks";
import { BoltIcon } from "@solar-icons/react/outline/bolt";
import { BranchingPathsUpIcon } from "@solar-icons/react/outline/branching-paths-up";
import { CalendarIcon } from "@solar-icons/react/outline/calendar";
import { CardIcon } from "@solar-icons/react/outline/card";
import { ChartIcon } from "@solar-icons/react/outline/chart";
import { CloudIcon } from "@solar-icons/react/outline/cloud";
import { CodeIcon } from "@solar-icons/react/outline/code";
import { CompassIcon } from "@solar-icons/react/outline/compass";
import { CpuIcon } from "@solar-icons/react/outline/cpu";
import { DangerTriangleIcon } from "@solar-icons/react/outline/danger-triangle";
import { DatabaseIcon } from "@solar-icons/react/outline/database";
import { DocumentTextIcon } from "@solar-icons/react/outline/document-text";
import { DownloadMinimalisticIcon } from "@solar-icons/react/outline/download-minimalistic";
import { FolderIcon } from "@solar-icons/react/outline/folder";
import { GlobalIcon } from "@solar-icons/react/outline/global";
import { HistoryIcon } from "@solar-icons/react/outline/history";
import { KeyIcon } from "@solar-icons/react/outline/key";
import { LightbulbIcon } from "@solar-icons/react/outline/lightbulb";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { PlayIcon } from "@solar-icons/react/outline/play";
import { PlugIcon } from "@solar-icons/react/outline/plug";
import { QuestionCircleIcon } from "@solar-icons/react/outline/question-circle";
import { RefreshIcon } from "@solar-icons/react/outline/refresh";
import { ReplyIcon } from "@solar-icons/react/outline/reply";
import { RocketIcon } from "@solar-icons/react/outline/rocket";
import { ServerIcon } from "@solar-icons/react/outline/server";
import { SettingsIcon } from "@solar-icons/react/outline/settings";
import { SpeedometerMiddleIcon } from "@solar-icons/react/outline/speedometer-middle";
import { TextFieldIcon } from "@solar-icons/react/outline/text-field";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { UserCircleIcon } from "@solar-icons/react/outline/user-circle";
import { WidgetIcon } from "@solar-icons/react/outline/widget";
import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { pageIconUrl, pageLogos, slugOf } from "./page-logos.ts";
import type { SidebarSection } from "./sidebar.ts";

const pageIcons: Record<string, ComponentType> = {
  "general/getting-started/introduction": CompassIcon,
  "general/getting-started/concepts": LightbulbIcon,
  "general/workflows/editor": PenIcon,
  "general/workflows/triggers": BoltIcon,
  "general/workflows/expressions": TextFieldIcon,
  "general/workflows/publishing": RocketIcon,
  "general/workflows/templates": WidgetIcon,
  "general/workflows/runs": PlayIcon,
  "general/workflows/errors": DangerTriangleIcon,
  "general/nodes/http-request": GlobalIcon,
  "general/nodes/code": CodeIcon,
  "general/nodes/logic": BranchingPathsUpIcon,
  "general/nodes/data": DatabaseIcon,
  "general/nodes/webhook-replies": ReplyIcon,
  "general/nodes/run-workflow": PlayIcon,
  "general/projects/overview": FolderIcon,
  "general/projects/secrets": KeyIcon,
  "general/projects/storage": DatabaseIcon,
  "general/projects/trash": TrashBinTrashIcon,
  "general/plugins/overview": BlocksIcon,
  "general/agents/connect": PlugIcon,
  "general/agents/tools": CpuIcon,
  "general/reference/limits": SpeedometerMiddleIcon,
  "general/reference/faq": QuestionCircleIcon,
  "cloud/overview": CloudIcon,
  "cloud/account": UserCircleIcon,
  "cloud/subscription": CardIcon,
  "cloud/billing": BillListIcon,
  "cloud/usage": ChartIcon,
  "cloud/support": QuestionCircleIcon,
  "self-hosted/overview": ServerIcon,
  "self-hosted/installation": DownloadMinimalisticIcon,
  "self-hosted/upgrading": RefreshIcon,
  "self-hosted/public-address": GlobalIcon,
  "self-hosted/configuration": SettingsIcon,
  "self-hosted/scheduling": CalendarIcon,
  "self-hosted/backups-and-upgrades": HistoryIcon,
};

export async function writePageIcons(root: string, sidebar: SidebarSection[]) {
  await rm(`${root}/public/page-icons`, { recursive: true, force: true });
  const slugs = sidebar
    .flatMap((section) => section.groups.flatMap((group) => group.links))
    .map((link) => slugOf(link.path))
    .filter((slug) => !pageLogos[slug]);
  await Promise.all(
    slugs.map((slug) => {
      const svg = renderToStaticMarkup(createElement(pageIcons[slug] ?? DocumentTextIcon));
      return Bun.write(`${root}/public${pageIconUrl(slug)}`, svg);
    }),
  );
}
