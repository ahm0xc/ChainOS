import type { ReactNode } from "react";

import { AppLink } from "./app-link.tsx";

const variants = {
  primary: "bg-glow text-page hover:bg-white",
  secondary: "bg-raised text-ink shadow-control hover:bg-line",
  ghost: "text-ink hover:bg-ink/10",
};

const sizes = {
  md: "h-8 px-3",
  lg: "h-9 px-4",
};

export function LinkButton({
  href,
  variant = "secondary",
  size = "md",
  className = "",
  children,
}: {
  href: string;
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AppLink
      href={href}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-[13px]/5 font-medium tracking-[-0.01em] transition-[background-color,transform] duration-150 ease-out active:scale-[0.97] ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {children}
    </AppLink>
  );
}
