import { cn } from "cn"

function Showcase({
  title,
  span = 1,
  align = "center",
  className,
  children,
}: {
  title: string
  span?: 1 | 2 | 3
  align?: "center" | "stretch"
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      data-span={span}
      className="flex min-w-0 flex-col rounded-[14px] border-[0.5px] border-edge-tray bg-surface-tray px-[5px] pb-[5px] shadow-card data-[span=2]:md:col-span-2 data-[span=3]:md:col-span-2 data-[span=3]:xl:col-span-3"
    >
      <h3 className="flex min-h-[41px] items-center px-[13px] text-[13px]/5 font-medium tracking-[-0.005em] text-fg-primary">
        {title}
      </h3>
      <div
        className={cn(
          "flex min-h-[220px] min-w-0 grow flex-col gap-4 overflow-hidden rounded-[10px] border-[0.5px] border-edge-tray-panel bg-surface-tray-panel p-6 shadow-tray-panel",
          align === "center" && "items-center justify-center",
          className
        )}
      >
        {children}
      </div>
    </section>
  )
}

export { Showcase }
