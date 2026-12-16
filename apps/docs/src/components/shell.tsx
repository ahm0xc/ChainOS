import type { ReactNode } from "react";

import { Header } from "./header.tsx";

export function Shell({
  path,
  aside,
  children,
}: {
  path: string;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <a className="skip-link" href="#_top">
        Skip to content
      </a>
      <div className={aside ? "shell wide" : "shell"}>
        <header className="site-header">
          <Header path={path} />
        </header>
        <div className="page-frame">
          {aside}
          {children}
        </div>
      </div>
    </>
  );
}
