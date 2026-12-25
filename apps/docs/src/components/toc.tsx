import type { TocLink } from "hamur/markdown";
import { useEffect, useRef } from "react";

import { bindTocSpy } from "../lib/toc-spy.ts";

interface FlatLink {
  id: string;
  text: string;
  level: number;
}

function flatten(links: TocLink[], level = 0): FlatLink[] {
  return links.flatMap((link) => [
    { id: link.id, text: link.text, level },
    ...flatten(link.children, level + 1),
  ]);
}

export function Toc({ links }: { links: TocLink[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => (ref.current ? bindTocSpy(ref.current) : undefined), [links]);

  return (
    <div className="toc" ref={ref}>
      <p className="label" id="on-this-page">
        On this page
      </p>
      <nav aria-labelledby="on-this-page">
        <span className="toc-progress" aria-hidden="true" />
        <ul>
          {flatten(links).map((link) => (
            <li key={link.id}>
              <a
                className="toc-link"
                href={`#${link.id}`}
                title={link.text}
                style={{ paddingInlineStart: `${0.75 + link.level * 0.75}rem` }}
              >
                {link.text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
