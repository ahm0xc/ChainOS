import { Link } from "@hamur/adapter-react";

import { sectionIdOf, sections } from "../lib/sections.ts";
import { Logo } from "./logo.tsx";
import { SearchTrigger } from "./search-trigger.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";

export function Header({ path }: { path: string }) {
  const current = sectionIdOf(path);
  return (
    <div className="bar">
      <Link to={sections[0].path} className="brand">
        <Logo />
        <span>ChainOS</span>
      </Link>
      <nav className="sections" aria-label="Docs versions" data-sections>
        {sections.map((section) => (
          <Link
            key={section.id}
            to={section.path}
            data-section={section.id}
            aria-current={section.id === current ? "true" : undefined}
          >
            {section.label}
          </Link>
        ))}
      </nav>
      <div className="links">
        <SearchTrigger />
        <a href="https://github.com/ahm0xc/ChainOS">GitHub</a>
        <ThemeToggle />
      </div>
    </div>
  );
}
