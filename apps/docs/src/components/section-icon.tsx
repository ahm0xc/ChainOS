import { BlocksIcon } from "@solar-icons/react/outline/blocks";
import { Book2Icon } from "@solar-icons/react/outline/book-2";
import { CloudIcon } from "@solar-icons/react/outline/cloud";
import { ServerIcon } from "@solar-icons/react/outline/server";

import type { Section } from "../lib/sections.ts";

const icons = {
  guides: Book2Icon,
  plugins: BlocksIcon,
  "self-hosted": ServerIcon,
  cloud: CloudIcon,
};

export function SectionIcon({ id }: { id: Section["id"] }) {
  const Icon = icons[id];
  return <Icon aria-hidden="true" />;
}
