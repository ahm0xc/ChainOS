import type { ReactNode } from "react";

const variants = {
  primary: "bg-ink text-page hover:bg-white",
  secondary:
    "bg-raised text-ink shadow-[inset_0_0_0_0.5px_var(--color-line),0_1px_2px_rgb(0_0_0/0.4)] hover:bg-line",
  ghost: "text-ink hover:bg-ink/10",
};

export function LinkButton({
  href,
  variant = "secondary",
  children,
}: {
  href: string;
  variant?: keyof typeof variants;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px]/5 font-medium tracking-[-0.01em] transition-colors ${variants[variant]}`}
    >
      {children}
    </a>
  );
}
