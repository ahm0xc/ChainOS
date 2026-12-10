import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "group/badge inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-[5px] overflow-hidden rounded-[6px] border-[0.5px] border-transparent px-[7px] text-[12px]/4 font-medium tracking-[-0.005em] whitespace-nowrap tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default:
          "border-brand-border bg-brand-bg text-brand-strong [a]:hover:bg-brand-bg/80",
        secondary:
          "border-edge-strong bg-surface-badge text-fg-secondary shadow-badge [a]:hover:text-fg-primary",
        outline:
          "border-edge-control text-fg-secondary [a]:hover:bg-surface-hover [a]:hover:text-fg-primary",
        success:
          "border-status-live/45 bg-status-live/12 text-status-live",
        info: "border-status-deploying/45 bg-status-deploying/12 text-status-deploying",
        warning:
          "border-status-pending/45 bg-status-pending/12 text-status-pending",
        destructive:
          "border-status-down/45 bg-status-down/12 text-status-down",
        ghost:
          "text-fg-tertiary hover:bg-surface-hover hover:text-fg-secondary",
        link: "text-brand-strong underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
