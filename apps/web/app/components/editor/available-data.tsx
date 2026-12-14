import { Button } from "#app/components/ui/button";
import { toast } from "#app/components/ui/toast";

function copy(text: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.add({ title: "Copied", description: text }))
    .catch(() =>
      toast.add({
        type: "error",
        title: "Couldn’t copy",
        description: "Your browser blocked access to the clipboard.",
      }),
    );
}

export function AvailableData({ paths, wrap }: { paths: string[]; wrap: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
          Available data
        </span>
        <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
          {wrap
            ? "Click to copy, then paste into any field."
            : "Click to copy, then use it in your code."}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {paths.map((path) => (
          <Button
            key={path}
            variant="outline"
            size="xs"
            className="max-w-full font-mono font-normal"
            onClick={() => copy(wrap ? `{{ ${path} }}` : path)}
          >
            <span className="truncate">{path}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
