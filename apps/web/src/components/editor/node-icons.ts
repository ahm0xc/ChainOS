import {
  ArrowsSplitIcon,
  BracketsCurlyIcon,
  ClockIcon,
  CodeIcon,
  CubeIcon,
  CurrencyCircleDollarIcon,
  CursorClickIcon,
  DatabaseIcon,
  DiscordLogoIcon,
  EnvelopeSimpleIcon,
  GitBranchIcon,
  GithubLogoIcon,
  GlobeIcon,
  GoogleDriveLogoIcon,
  HourglassIcon,
  PaperPlaneTiltIcon,
  PuzzlePieceIcon,
  RepeatIcon,
  SparkleIcon,
  TreeStructureIcon,
  UserCircleIcon,
  WarningCircleIcon,
  WebhooksLogoIcon,
  YoutubeLogoIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { nodeOf } from "@repo/engine/registry";
import type { RegisteredNode } from "@repo/engine/registry";

const icons: Record<string, Icon> = {
  ArrowsSplit: ArrowsSplitIcon,
  BracketsCurly: BracketsCurlyIcon,
  Clock: ClockIcon,
  Code: CodeIcon,
  Cube: CubeIcon,
  CurrencyCircleDollar: CurrencyCircleDollarIcon,
  CursorClick: CursorClickIcon,
  Database: DatabaseIcon,
  DiscordLogo: DiscordLogoIcon,
  EnvelopeSimple: EnvelopeSimpleIcon,
  GitBranch: GitBranchIcon,
  GithubLogo: GithubLogoIcon,
  Globe: GlobeIcon,
  GoogleDriveLogo: GoogleDriveLogoIcon,
  Hourglass: HourglassIcon,
  PaperPlaneTilt: PaperPlaneTiltIcon,
  Repeat: RepeatIcon,
  Sparkle: SparkleIcon,
  TreeStructure: TreeStructureIcon,
  UserCircle: UserCircleIcon,
  WebhooksLogo: WebhooksLogoIcon,
  YoutubeLogo: YoutubeLogoIcon,
};

export function iconOf(name: string): Icon {
  return icons[name] ?? PuzzlePieceIcon;
}

export type NodeView = {
  label: string;
  description: string;
  Icon: Icon;
  isTrigger: boolean;
  definition: RegisteredNode | null;
};

export function nodeViewOf(type: string): NodeView {
  const definition = nodeOf(type);
  if (!definition) {
    return {
      label: "Unavailable node",
      description: `${type} is not available in this app. Remove this node to run the workflow.`,
      Icon: WarningCircleIcon,
      isTrigger: false,
      definition: null,
    };
  }
  return {
    label: definition.label,
    description: definition.description,
    Icon: iconOf(definition.icon),
    isTrigger: definition.isTrigger,
    definition,
  };
}
