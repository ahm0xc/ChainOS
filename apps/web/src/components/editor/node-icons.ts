import type { NodeType } from '@repo/engine/graph'
import {
  ArrowsSplitIcon,
  BracketsCurlyIcon,
  ClockIcon,
  CodeIcon,
  CursorClickIcon,
  DatabaseIcon,
  GitBranchIcon,
  GlobeIcon,
  HourglassIcon,
  PaperPlaneTiltIcon,
  RepeatIcon,
  TreeStructureIcon,
  WebhooksLogoIcon,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'

export const nodeIcons: Record<NodeType, Icon> = {
  manual_trigger: CursorClickIcon,
  webhook_trigger: WebhooksLogoIcon,
  schedule_trigger: ClockIcon,
  http_request: GlobeIcon,
  code: CodeIcon,
  set: BracketsCurlyIcon,
  if: GitBranchIcon,
  switch: ArrowsSplitIcon,
  loop: RepeatIcon,
  wait: HourglassIcon,
  respond_webhook: PaperPlaneTiltIcon,
  run_workflow: TreeStructureIcon,
  storage: DatabaseIcon,
}
