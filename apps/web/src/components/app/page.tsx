import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

import { SidebarTrigger } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";

export function PageHeader({
  title,
  parent,
  children,
  className,
}: {
  title: string | undefined;
  parent?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "mx-auto flex w-full max-w-[1120px] shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 px-5 pt-5",
        className,
      )}
    >
      <SidebarTrigger className="-ml-1.5 md:hidden" />
      {parent && (
        <>
          <span className="text-fg-tertiary [&>a]:hover:text-fg-primary truncate text-[13px]/5 [&>a]:transition-colors [&>a]:duration-150">
            {parent}
          </span>
          <span className="text-fg-faint text-[13px]/5">/</span>
        </>
      )}
      {title === undefined ? (
        <div className="min-w-0 grow">
          <Skeleton className={parent ? "my-1 h-3 w-36" : "my-1 h-4 w-44"} />
        </div>
      ) : (
        <h1
          className={cn(
            "min-w-0 grow truncate font-medium text-fg-primary",
            parent ? "text-[13px]/5 tracking-[-0.01em]" : "text-[20px]/6 tracking-[-0.015em]",
          )}
        >
          {title}
        </h1>
      )}
      {children}
    </header>
  );
}

export function PageBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("mx-auto flex w-full max-w-[1120px] min-w-0 flex-col gap-4 p-5", className)}
      {...props}
    />
  );
}
