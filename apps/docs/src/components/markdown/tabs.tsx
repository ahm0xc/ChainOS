import { useHotkey } from "@tanstack/react-hotkeys";
import { Children, isValidElement, useId, useRef, useState } from "react";
import type { ReactElement, ReactNode, RefObject } from "react";

interface TabProps {
  label?: unknown;
  children?: ReactNode;
}

export function Tab({ children }: TabProps) {
  return children;
}

function useTabKeys(
  listRef: RefObject<HTMLUListElement | null>,
  count: number,
  select: (at: number) => void,
  current: number,
) {
  const options = { target: listRef, ignoreInputs: false } as const;
  useHotkey("ArrowLeft", () => select((current - 1 + count) % count), options);
  useHotkey("ArrowRight", () => select((current + 1) % count), options);
  useHotkey("Home", () => select(0), options);
  useHotkey("End", () => select(count - 1), options);
}

export function Tabs({ children }: { children?: ReactNode }) {
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [selected, setSelected] = useState(0);
  const panels = Children.toArray(children).filter((child): child is ReactElement<TabProps> =>
    isValidElement(child),
  );

  const select = (at: number) => {
    setSelected(at);
    requestAnimationFrame(() =>
      listRef.current?.querySelectorAll<HTMLElement>("[role=tab]")[at]?.focus(),
    );
  };

  useTabKeys(listRef, panels.length, select, selected);

  return (
    <div className="tabs">
      <div className="tablist-wrapper not-content">
        <ul role="tablist" ref={listRef}>
          {panels.map((panel, at) => (
            <li role="presentation" className="tab" key={panel.key}>
              <a
                role="tab"
                href={`#${id}-panel-${at}`}
                id={`${id}-tab-${at}`}
                aria-selected={at === selected}
                tabIndex={at === selected ? 0 : -1}
                onClick={(event) => {
                  event.preventDefault();
                  select(at);
                }}
              >
                {typeof panel.props.label === "string" ? panel.props.label : ""}
              </a>
            </li>
          ))}
        </ul>
      </div>
      {panels.map((panel, at) => (
        <div
          key={panel.key}
          id={`${id}-panel-${at}`}
          aria-labelledby={`${id}-tab-${at}`}
          role="tabpanel"
          hidden={at !== selected}
        >
          {panel.props.children}
        </div>
      ))}
    </div>
  );
}
