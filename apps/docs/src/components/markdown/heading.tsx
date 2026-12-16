import { isValidElement } from "react";
import type { ReactNode } from "react";

const anchorPath =
  "m12.11 15.39-3.88 3.88a2.52 2.52 0 0 1-3.5 0 2.47 2.47 0 0 1 0-3.5l3.88-3.88a1 1 0 1 0-1.42-1.42l-3.88 3.89a4.48 4.48 0 0 0 6.33 6.33l3.89-3.88a1 1 0 0 0-1.42-1.42m8.58-12.08a4.49 4.49 0 0 0-6.33 0l-3.89 3.88a1 1 0 1 0 1.42 1.42l3.88-3.88a2.52 2.52 0 0 1 3.5 0 2.47 2.47 0 0 1 0 3.5l-3.88 3.88a1 1 0 0 0 0 1.42 1 1 0 0 0 1.42 0l3.88-3.89a4.49 4.49 0 0 0 0-6.33M8.83 15.17a1 1 0 0 0 .71.29 1 1 0 0 0 .71-.29l4.92-4.92a1 1 0 1 0-1.42-1.42l-4.92 4.92a1 1 0 0 0 0 1.42";

export function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

export function heading(Tag: "h2" | "h3" | "h4" | "h5" | "h6") {
  return function Heading({ id = "", children }: { id?: string; children?: ReactNode }) {
    return (
      <div className={`heading level-${Tag}`}>
        <Tag id={id}>{children}</Tag>
        <a className="anchor" href={`#${id}`}>
          <span aria-hidden="true" className="anchor-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d={anchorPath} />
            </svg>
          </span>
          <span className="sr-only">Section titled “{textOf(children)}”</span>
        </a>
      </div>
    );
  };
}
