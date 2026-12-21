import type { MouseEventHandler, ReactNode } from "react";

import { newTabProps } from "../lib/utils.ts";

export function AppLink({
  href,
  className,
  onClick,
  children,
}: {
  href: string;
  className?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children: ReactNode;
}) {
  return (
    <a href={href} {...newTabProps(href)} className={className} onClick={onClick}>
      {children}
    </a>
  );
}
