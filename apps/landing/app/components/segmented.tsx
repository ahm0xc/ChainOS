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
}: {
  label: string;
  items: SegmentedItem<T>[];
  value: T;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="group/segmented bg-well shadow-control relative inline-flex max-w-full rounded-lg p-0.5"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-id={item.id}
          aria-pressed={item.id === value}
          className={`${segment} text-muted hover:text-soft aria-pressed:bg-line aria-pressed:text-ink group-data-ready/segmented:aria-pressed:bg-transparent group-data-ready/segmented:aria-pressed:text-muted transition-colors duration-150`}
        >
          <SegmentLabel item={item} />
        </button>
      ))}
      <div
        data-active
        aria-hidden="true"
        className="bg-line text-ink pointer-events-none absolute inset-0 flex rounded-lg p-0.5 opacity-0 transition-[clip-path] duration-250 ease-out group-data-ready/segmented:opacity-100"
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
