import { nodeOf } from "@repo/engine/registry";
import type { RegisteredNode } from "@repo/engine/registry";
import { BoxIcon as BoxBoldIcon } from "@solar-icons/react/bold/box";
import { BracesIcon as BracesBoldIcon } from "@solar-icons/react/bold/braces";
import { BranchingPathsDownIcon as BranchingPathsDownBoldIcon } from "@solar-icons/react/bold/branching-paths-down";
import { ClipboardTextIcon as ClipboardTextBoldIcon } from "@solar-icons/react/bold/clipboard-text";
import { ClockCircleIcon as ClockCircleBoldIcon } from "@solar-icons/react/bold/clock-circle";
import { CodeIcon as CodeBoldIcon } from "@solar-icons/react/bold/code";
import { CursorClickIcon as CursorClickBoldIcon } from "@solar-icons/react/bold/cursor-click";
import { DangerTriangleIcon as DangerTriangleBoldIcon } from "@solar-icons/react/bold/danger-triangle";
import { DatabaseIcon as DatabaseBoldIcon } from "@solar-icons/react/bold/database";
import { DollarIcon as DollarBoldIcon } from "@solar-icons/react/bold/dollar";
import { GitBranchIcon as GitBranchBoldIcon } from "@solar-icons/react/bold/git-branch";
import { GlobeIcon as GlobeBoldIcon } from "@solar-icons/react/bold/globe";
import { HourglassIcon as HourglassBoldIcon } from "@solar-icons/react/bold/hourglass";
import { LetterIcon as LetterBoldIcon } from "@solar-icons/react/bold/letter";
import { LinkRoundIcon as LinkRoundBoldIcon } from "@solar-icons/react/bold/link-round";
import { MicrophoneIcon as MicrophoneBoldIcon } from "@solar-icons/react/bold/microphone";
import { PuzzleIcon as PuzzleBoldIcon } from "@solar-icons/react/bold/puzzle";
import { RepeatIcon as RepeatBoldIcon } from "@solar-icons/react/bold/repeat";
import { SendSquareIcon as SendSquareBoldIcon } from "@solar-icons/react/bold/send-square";
import { StarsIcon as StarsBoldIcon } from "@solar-icons/react/bold/stars";
import { StopCircleIcon as StopCircleBoldIcon } from "@solar-icons/react/bold/stop-circle";
import { StructureIcon as StructureBoldIcon } from "@solar-icons/react/bold/structure";
import { UserCircleIcon as UserCircleBoldIcon } from "@solar-icons/react/bold/user-circle";
import type { ComponentType } from "react";

import {
  DiscordIcon,
  GithubIcon,
  GoogleCalendarIcon,
  GoogleDocsIcon,
  GoogleDriveIcon,
  GoogleFormsIcon,
  GoogleSheetsIcon,
  NotionIcon,
  SlackIcon,
  VercelIcon,
  YoutubeIcon,
} from "~/components/ui/brand-icons";

type NodeIcon = ComponentType<{ className?: string }>;

const icons: Record<string, NodeIcon> = {
  ArrowsSplit: BranchingPathsDownBoldIcon,
  BracketsCurly: BracesBoldIcon,
  ClipboardText: ClipboardTextBoldIcon,
  Clock: ClockCircleBoldIcon,
  Code: CodeBoldIcon,
  Cube: BoxBoldIcon,
  CurrencyCircleDollar: DollarBoldIcon,
  CursorClick: CursorClickBoldIcon,
  Database: DatabaseBoldIcon,
  DiscordLogo: DiscordIcon,
  EnvelopeSimple: LetterBoldIcon,
  GitBranch: GitBranchBoldIcon,
  GithubLogo: GithubIcon,
  Globe: GlobeBoldIcon,
  GoogleCalendarLogo: GoogleCalendarIcon,
  GoogleDocsLogo: GoogleDocsIcon,
  GoogleDriveLogo: GoogleDriveIcon,
  GoogleFormsLogo: GoogleFormsIcon,
  GoogleSheetsLogo: GoogleSheetsIcon,
  Hourglass: HourglassBoldIcon,
  Microphone: MicrophoneBoldIcon,
  NotionLogo: NotionIcon,
  PaperPlaneTilt: SendSquareBoldIcon,
  Repeat: RepeatBoldIcon,
  SlackLogo: SlackIcon,
  Sparkle: StarsBoldIcon,
  StopCircle: StopCircleBoldIcon,
  TreeStructure: StructureBoldIcon,
  UserCircle: UserCircleBoldIcon,
  VercelLogo: VercelIcon,
  Warning: DangerTriangleBoldIcon,
  WebhooksLogo: LinkRoundBoldIcon,
  YoutubeLogo: YoutubeIcon,
};

export function iconOf(name: string): NodeIcon {
  return icons[name] ?? PuzzleBoldIcon;
}

export type NodeView = {
  label: string;
  description: string;
  isTrigger: boolean;
  definition: RegisteredNode | null;
};

export function nodeViewOf(type: string): NodeView {
  const definition = nodeOf(type);
  if (!definition) {
    return {
      label: "Unavailable node",
      description: `${type} is not available in this app. Remove this node to run the workflow.`,
      isTrigger: false,
      definition: null,
    };
  }
  return {
    label: definition.label,
    description: definition.description,
    isTrigger: definition.isTrigger,
    definition,
  };
}

export function isTestable(view: NodeView) {
  return view.definition !== null && !view.isTrigger;
}
