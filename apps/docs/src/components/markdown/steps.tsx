import type { ReactNode } from "react";

export function Steps({ children }: { children?: ReactNode }) {
  return <ol className="steps">{children}</ol>;
}

export function Step({ title, children }: { title?: unknown; children?: ReactNode }) {
  return (
    <li className="step">
      {typeof title === "string" ? <p className="step__title">{title}</p> : null}
      <div className="step__body">{children}</div>
    </li>
  );
}
