import { Link } from "@tanstack/react-router";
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
  if (!href.startsWith("/")) {
    return (
      <a href={href} {...newTabProps(href)} className={className} onClick={onClick}>
        {children}
      </a>
    );
  }

  const [path, hash] = href.split("#");

  return (
    <Link to={path} hash={hash} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}
