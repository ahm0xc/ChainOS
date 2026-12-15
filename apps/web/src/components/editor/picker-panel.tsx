import { AltArrowRightIcon } from "@solar-icons/react/outline/alt-arrow-right";
import { ArrowLeftIcon } from "@solar-icons/react/outline/arrow-left";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "~/components/ui/item";

export function matchesQuery(query: string, ...texts: string[]) {
  return texts.some((text) => text.toLowerCase().includes(query));
}

export function countLabel(count: number, noun: string) {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

export function PickerRow({
  media,
  title,
  description,
  opensGroup = false,
  disabled = false,
  onClick,
}: {
  media: ReactNode;
  title: string;
  description: string;
  opensGroup?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Item
      size="sm"
      role="listitem"
      render={<button type="button" disabled={disabled} onClick={onClick} />}
    >
      {media}
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        <ItemDescription>{description}</ItemDescription>
      </ItemContent>
      {opensGroup ? (
        <ItemActions>
          <AltArrowRightIcon className="text-fg-muted size-3.5" />
        </ItemActions>
      ) : null}
    </Item>
  );
}

export function PickerIcon({ children }: { children: ReactNode }) {
  return <ItemMedia variant="icon">{children}</ItemMedia>;
}

export function PickerSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-fg-muted px-3 text-[12px]/4 font-medium">{heading}</h3>
      {children}
    </section>
  );
}

export function PickerNote({ children }: { children: ReactNode }) {
  return <p className="text-fg-tertiary px-3 py-2 text-[13px]/5">{children}</p>;
}

export function PickerPanel({
  label,
  title,
  description,
  media,
  backLabel,
  onBack,
  onClose,
  search,
  searchPlaceholder,
  onSearchChange,
  footer,
  children,
}: {
  label: string;
  title: string;
  description?: string;
  media?: ReactNode;
  backLabel?: string;
  onBack?: () => void;
  onClose: () => void;
  search: string;
  searchPlaceholder: string;
  onSearchChange: (search: string) => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside aria-label={label} className="bg-surface-main flex h-full min-w-0 flex-col">
      <header className="flex shrink-0 flex-col gap-1 px-4 pt-3.5 pb-3">
        <div className="flex items-center gap-2">
          {onBack ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={backLabel}
              className="text-fg-tertiary -ml-1.5"
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </Button>
          ) : null}
          {media}
          <h2 className="text-fg-primary min-w-0 grow truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {title}
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close the panel"
            className="-mr-1.5"
            onClick={onClose}
          >
            <CloseIcon />
          </Button>
        </div>
        {description ? (
          <p className="text-fg-tertiary truncate text-[12.5px]/[18px] tracking-[-0.005em]">
            {description}
          </p>
        ) : null}
      </header>
      <div className="shrink-0 px-4 pb-3">
        <InputGroup>
          <InputGroupAddon>
            <MagnifierIcon />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={search}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </InputGroup>
      </div>
      <div className="flex min-h-0 grow flex-col gap-5 overflow-y-auto px-1.5 pb-4">{children}</div>
      {footer ? (
        <footer className="border-edge-row flex shrink-0 flex-col gap-2 border-t-[0.5px] p-4">
          {footer}
        </footer>
      ) : null}
    </aside>
  );
}
