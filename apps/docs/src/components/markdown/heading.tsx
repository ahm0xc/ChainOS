import { isValidElement } from "react";
import type { ReactNode } from "react";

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
        <a className="anchor" href={`#${id}`}>
          <span aria-hidden="true">#</span>
          <span className="sr-only">Section titled “{textOf(children)}”</span>
        </a>
        <Tag id={id}>{children}</Tag>
      </div>
    );
  };
}
