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
import { FileDownloadIcon } from "@solar-icons/react/outline/file-download";
import { FlagIcon } from "@solar-icons/react/outline/flag";
import { FolderIcon } from "@solar-icons/react/outline/folder";
import { GitMergeIcon } from "@solar-icons/react/outline/git-merge";
import { GlobalIcon } from "@solar-icons/react/outline/global";
import { HistoryIcon } from "@solar-icons/react/outline/history";
import { KeyIcon } from "@solar-icons/react/outline/key";
import { LayersIcon } from "@solar-icons/react/outline/layers";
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
import { UserPlusIcon } from "@solar-icons/react/outline/user-plus";
import { WidgetIcon } from "@solar-icons/react/outline/widget";
import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { pageIconUrl, pageLogos, slugOf } from "./page-logos.ts";
import type { SidebarSection } from "./sidebar.ts";

const pageIcons: Record<string, ComponentType> = {
  "guides/getting-started/introduction": CompassIcon,
  "guides/getting-started/quickstart": FlagIcon,
  "guides/getting-started/concepts": LightbulbIcon,
  "guides/workflows/editor": PenIcon,
  "guides/workflows/triggers": BoltIcon,
  "guides/workflows/expressions": TextFieldIcon,
  "guides/workflows/publishing": RocketIcon,
  "guides/workflows/templates": WidgetIcon,
  "guides/workflows/files": FileDownloadIcon,
  "guides/workflows/runs": PlayIcon,
  "guides/workflows/errors": DangerTriangleIcon,
  "guides/nodes/http-request": GlobalIcon,
  "guides/nodes/code": CodeIcon,
  "guides/nodes/logic": BranchingPathsUpIcon,
  "guides/nodes/merge": GitMergeIcon,
  "guides/nodes/lists": LayersIcon,
  "guides/nodes/data": DatabaseIcon,
  "guides/nodes/webhook-replies": ReplyIcon,
  "guides/nodes/run-workflow": PlayIcon,
  "guides/projects/overview": FolderIcon,
  "guides/projects/secrets": KeyIcon,
  "guides/projects/storage": DatabaseIcon,
  "guides/projects/trash": TrashBinTrashIcon,
  "plugins/overview": BlocksIcon,
  "guides/agents/connect": PlugIcon,
  "guides/agents/tools": CpuIcon,
  "guides/api/overview": KeyIcon,
  "guides/api/reference": CodeIcon,
  "guides/reference/limits": SpeedometerMiddleIcon,
  "guides/reference/faq": QuestionCircleIcon,
  "cloud/overview": CloudIcon,
  "cloud/account": UserCircleIcon,
  "cloud/subscription": CardIcon,
  "cloud/billing": BillListIcon,
  "cloud/usage": ChartIcon,
  "cloud/support": QuestionCircleIcon,
  "self-hosted/overview": ServerIcon,
  "self-hosted/first-steps": UserPlusIcon,
  "self-hosted/upgrading": RefreshIcon,
  "self-hosted/public-address": GlobalIcon,
  "self-hosted/configuration": SettingsIcon,
  "self-hosted/scheduling": CalendarIcon,
  "self-hosted/backups": HistoryIcon,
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
