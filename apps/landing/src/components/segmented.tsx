import { useLayoutEffect, useRef } from "react";

type SegmentedItem<T extends string> = { id: T; label: string; icon?: string; invert?: boolean };

function SegmentLabel<T extends string>({ item }: { item: SegmentedItem<T> }) {
  return (
    <>
      {item.icon ? (
        <img
          src={item.icon}
          width={14}
          height={14}
          alt=""
          loading="lazy"
          className={`hidden size-3.5 sm:block ${item.invert ? "invert" : ""}`}
        />
      ) : null}
      {item.label}
    </>
  );
}

const segment =
  "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px]/5 font-medium tracking-[-0.005em] sm:px-2.5";

export function Segmented<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: SegmentedItem<T>[];
  value: T;
  onChange: (id: T) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const active = activeRef.current;
    if (!root || !active) return;

    function clip() {
      const button = root?.querySelector<HTMLElement>(`[data-id="${value}"]`);
      if (!root || !active || !button) return;
      const right = root.offsetWidth - button.offsetLeft - button.offsetWidth;
      active.style.clipPath = `inset(2px ${right}px 2px ${button.offsetLeft}px round 6px)`;
    }

    clip();
    const observer = new ResizeObserver(clip);
    observer.observe(root);
    return () => observer.disconnect();
  }, [value]);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={label}
      className="bg-well shadow-control relative inline-flex max-w-full rounded-lg p-0.5"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-id={item.id}
          aria-pressed={item.id === value}
          onClick={() => onChange(item.id)}
          className={`${segment} text-muted hover:text-soft transition-colors duration-150`}
        >
          <SegmentLabel item={item} />
        </button>
      ))}
      <div
        ref={activeRef}
        aria-hidden="true"
        className="bg-line text-ink pointer-events-none absolute inset-0 flex rounded-lg p-0.5 transition-[clip-path] duration-250 ease-out"
      >
        {items.map((item) => (
          <span key={item.id} className={segment}>
            <SegmentLabel item={item} />
          </span>
        ))}
      </div>
    </div>
  );
}
