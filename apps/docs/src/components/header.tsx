import { Link } from "@hamur/adapter-react";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { HamburgerMenuIcon } from "@solar-icons/react/outline/hamburger-menu";
import { useHotkey } from "@tanstack/react-hotkeys";
import { useEffect, useRef, useState } from "react";

import { sections } from "../lib/sections.ts";
import type { SidebarSection } from "../lib/sidebar.ts";
import { Logo } from "./logo.tsx";
import { MobileNav } from "./mobile-nav.tsx";
import { SearchTrigger } from "./search-trigger.tsx";
import { SocialLinks } from "./social-links.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";
import { VersionMenu } from "./version-menu.tsx";

export function Header({ path, sidebar }: { path: string; sidebar: SidebarSection[] }) {
  const [open, setOpen] = useState(false);
  const opened = useRef(false);

  useEffect(() => setOpen(false), [path]);
  useHotkey("Escape", () => setOpen(false), { enabled: open });

  const toggle = () => {
    opened.current = true;
    setOpen((value) => !value);
  };

  return (
    <>
      <header className="site-header print:hidden">
        <div className="bar container">
          <div className="bar-start">
            <Link to={sections[0].path} className="brand">
              <Logo size={24} />
              <span>ChainOS</span>
            </Link>
            <VersionMenu />
          </div>
          <SearchTrigger />
          <div className="bar-end">
            <ThemeToggle />
            <SocialLinks />
          </div>
          <button
            className="menu-toggle icon-button"
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={toggle}
          >
            {open ? <CloseIcon aria-hidden="true" /> : <HamburgerMenuIcon aria-hidden="true" />}
          </button>
        </div>
      </header>
      {opened.current ? (
        <MobileNav sidebar={sidebar} path={path} open={open} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
