import { nodeOf } from "@repo/engine/registry";
import type { RegisteredNode } from "@repo/engine/registry";
import { BoxIcon as BoxBoldIcon } from "@solar-icons/react/bold/box";
import { BracesIcon as BracesBoldIcon } from "@solar-icons/react/bold/braces";
import { BranchingPathsDownIcon as BranchingPathsDownBoldIcon } from "@solar-icons/react/bold/branching-paths-down";
import { CalculatorIcon as CalculatorBoldIcon } from "@solar-icons/react/bold/calculator";
import { CalendarIcon as CalendarBoldIcon } from "@solar-icons/react/bold/calendar";
import { ClipboardTextIcon as ClipboardTextBoldIcon } from "@solar-icons/react/bold/clipboard-text";
import { ClockCircleIcon as ClockCircleBoldIcon } from "@solar-icons/react/bold/clock-circle";
import { CodeIcon as CodeBoldIcon } from "@solar-icons/react/bold/code";
import { CopyMinusIcon as CopyMinusBoldIcon } from "@solar-icons/react/bold/copy-minus";
import { CursorClickIcon as CursorClickBoldIcon } from "@solar-icons/react/bold/cursor-click";
import { DangerTriangleIcon as DangerTriangleBoldIcon } from "@solar-icons/react/bold/danger-triangle";
import { DatabaseIcon as DatabaseBoldIcon } from "@solar-icons/react/bold/database";
import { DollarIcon as DollarBoldIcon } from "@solar-icons/react/bold/dollar";
import { FileSpreadsheetIcon as FileSpreadsheetBoldIcon } from "@solar-icons/react/bold/file-spreadsheet";
import { FilterIcon as FilterBoldIcon } from "@solar-icons/react/bold/filter";
import { GitBranchIcon as GitBranchBoldIcon } from "@solar-icons/react/bold/git-branch";
import { GitMergeIcon as GitMergeBoldIcon } from "@solar-icons/react/bold/git-merge";
import { GlobeIcon as GlobeBoldIcon } from "@solar-icons/react/bold/globe";
import { HourglassIcon as HourglassBoldIcon } from "@solar-icons/react/bold/hourglass";
import { KeyIcon as KeyBoldIcon } from "@solar-icons/react/bold/key";
import { LayersIcon as LayersBoldIcon } from "@solar-icons/react/bold/layers";
import { LetterIcon as LetterBoldIcon } from "@solar-icons/react/bold/letter";
import { LinkRoundIcon as LinkRoundBoldIcon } from "@solar-icons/react/bold/link-round";
import { ListIcon as ListBoldIcon } from "@solar-icons/react/bold/list";
import { LockPasswordIcon as LockPasswordBoldIcon } from "@solar-icons/react/bold/lock-password";
import { MicrophoneIcon as MicrophoneBoldIcon } from "@solar-icons/react/bold/microphone";
import { PuzzleIcon as PuzzleBoldIcon } from "@solar-icons/react/bold/puzzle";
import { RepeatIcon as RepeatBoldIcon } from "@solar-icons/react/bold/repeat";
import { ScaleIcon as ScaleBoldIcon } from "@solar-icons/react/bold/scale";
import { ScissorsIcon as ScissorsBoldIcon } from "@solar-icons/react/bold/scissors";
import { SendSquareIcon as SendSquareBoldIcon } from "@solar-icons/react/bold/send-square";
import { SortVerticalIcon as SortVerticalBoldIcon } from "@solar-icons/react/bold/sort-vertical";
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
  ArrowsMerge: GitMergeBoldIcon,
  ArrowsSplit: BranchingPathsDownBoldIcon,
  BracketsCurly: BracesBoldIcon,
  Calculator: CalculatorBoldIcon,
  Calendar: CalendarBoldIcon,
  ClipboardText: ClipboardTextBoldIcon,
  Clock: ClockCircleBoldIcon,
  Code: CodeBoldIcon,
  CopySimple: CopyMinusBoldIcon,
  Cube: BoxBoldIcon,
  CurrencyCircleDollar: DollarBoldIcon,
  CursorClick: CursorClickBoldIcon,
  Database: DatabaseBoldIcon,
  DiscordLogo: DiscordIcon,
  EnvelopeSimple: LetterBoldIcon,
  FileCsv: FileSpreadsheetBoldIcon,
  Funnel: FilterBoldIcon,
  GitBranch: GitBranchBoldIcon,
  GithubLogo: GithubIcon,
  Globe: GlobeBoldIcon,
  GoogleCalendarLogo: GoogleCalendarIcon,
  GoogleDocsLogo: GoogleDocsIcon,
  GoogleDriveLogo: GoogleDriveIcon,
  GoogleFormsLogo: GoogleFormsIcon,
  GoogleSheetsLogo: GoogleSheetsIcon,
  Hourglass: HourglassBoldIcon,
  Key: KeyBoldIcon,
  LockKey: LockPasswordBoldIcon,
  Microphone: MicrophoneBoldIcon,
  NotionLogo: NotionIcon,
  PaperPlaneTilt: SendSquareBoldIcon,
  Repeat: RepeatBoldIcon,
  Rows: ListBoldIcon,
  Scales: ScaleBoldIcon,
  Scissors: ScissorsBoldIcon,
  SlackLogo: SlackIcon,
  SortAscending: SortVerticalBoldIcon,
  Sparkle: StarsBoldIcon,
  Stack: LayersBoldIcon,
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
