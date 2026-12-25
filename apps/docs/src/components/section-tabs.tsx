import { Link } from "@hamur/adapter-react";

import { sectionIdOf, sections } from "../lib/sections.ts";
import { SectionIcon } from "./section-icon.tsx";

export function SectionTabs({ path }: { path: string }) {
  const current = sectionIdOf(path);
  return (
    <div className="section-tabs print:hidden">
      <nav className="container" aria-label="Docs sections">
        {sections.map((section) => (
          <Link
            key={section.id}
            to={section.path}
            aria-current={section.id === current ? "true" : undefined}
          >
            <SectionIcon id={section.id} />
            {section.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
