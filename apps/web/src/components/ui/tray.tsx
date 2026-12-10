import * as React from "react"
import { cn } from "cn"

function Tray({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="tray"
      className={cn(
        "flex min-w-0 flex-col rounded-[14px] border-[0.5px] border-edge-tray bg-surface-tray px-[5px] pb-[5px] shadow-card",
        className
      )}
      {...props}
    />
  )
}

function TrayHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="tray-header"
      className={cn(
        "flex min-h-[43px] min-w-0 items-center gap-[9px] pt-3 pr-[11px] pb-[11px] pl-[13px] [&>svg]:size-[15px] [&>svg]:shrink-0 [&>svg]:text-fg-muted",
        className
      )}
      {...props}
    />
  )
}

function TrayTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="tray-title"
      className={cn(
        "min-w-0 shrink-0 truncate text-[13px]/5 font-medium tracking-[-0.005em] text-fg-primary",
        className
      )}
      {...props}
    />
  )
}

function TrayDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="tray-description"
      className={cn(
        "min-w-0 grow truncate text-[13px]/5 tracking-[-0.005em] text-fg-muted",
        className
      )}
      {...props}
    />
  )
}

function TrayPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tray-panel"
      className={cn(
        "flex min-h-0 grow flex-col overflow-hidden rounded-[10px] border-[0.5px] border-edge-tray-panel bg-surface-tray-panel shadow-tray-panel",
        className
      )}
      {...props}
    />
  )
}

function TrayRow({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tray-row"
      className={cn(
        "flex min-w-0 flex-col gap-2 border-b-[0.5px] border-edge-row px-[18px] py-4 last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TrayFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tray-footer"
      className={cn(
        "mt-auto flex items-center justify-end gap-2 bg-surface-card-footer py-2.5 pr-3 pl-[18px]",
        className
      )}
      {...props}
    />
  )
}

export {
  Tray,
  TrayHeader,
  TrayTitle,
  TrayDescription,
  TrayPanel,
  TrayRow,
  TrayFooter,
}
