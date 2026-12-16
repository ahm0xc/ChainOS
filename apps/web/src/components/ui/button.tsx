import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[13px]/5 font-medium tracking-[-0.01em] whitespace-nowrap transition-[background,box-shadow,color,scale] duration-150 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-invalid:outline-2 aria-invalid:outline-destructive/60 motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-linear-to-b from-primary-from to-primary-to text-primary-foreground shadow-button-primary hover:from-primary-hover-from hover:to-primary-hover-to",
        secondary:
          "bg-linear-to-b from-button-from to-button-to text-fg-primary shadow-button hover:from-button-hover-from hover:to-button-hover-to aria-expanded:from-button-hover-from aria-expanded:to-button-hover-to",
        outline:
          "border-[0.5px] border-edge-control bg-surface-control text-fg-primary hover:border-edge-strong hover:bg-surface-hover aria-expanded:border-edge-strong aria-expanded:bg-surface-hover",
        ghost:
          "text-fg-secondary hover:bg-surface-hover hover:text-fg-primary aria-expanded:bg-surface-raised aria-expanded:text-fg-primary",
        destructive:
          "bg-linear-to-b from-destructive-from to-destructive-to text-destructive-foreground shadow-button-primary hover:from-destructive-hover-from hover:to-destructive-hover-to",
        link: "text-brand-strong underline-offset-4 hover:underline",
        promo: "bg-promo-fg text-promo shadow-button hover:bg-promo-fg/90",
        "promo-ghost": "text-promo-fg-muted hover:bg-promo-fg/15 hover:text-promo-fg",
      },
      size: {
        default:
          "h-8 gap-[7px] px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 rounded-[6px] px-2 text-[12px]/4 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1.5 rounded-[7px] px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-2 rounded-[9px] px-3.5 text-[14px]/5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs": "size-6 rounded-[6px] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-[7px] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-9 rounded-[9px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      {...(props.nativeButton === false
        ? { "data-cuelume-select": "" }
        : { "data-cuelume-tap": "" })}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
