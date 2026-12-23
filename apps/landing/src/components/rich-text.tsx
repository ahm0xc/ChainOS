import { AppLink } from "./app-link.tsx";

const linkPattern = /(\[[^\]]+\]\([^)]+\))/;
const linkParts = /^\[([^\]]+)\]\(([^)]+)\)$/;

function Links({ text }: { text: string }) {
  return text.split(linkPattern).map((part, index) => {
    const link = linkParts.exec(part);
    if (!link) return part;
    const [, label = "", href = ""] = link;
    return (
      <AppLink
        key={index}
        href={href}
        className="text-ink underline decoration-[var(--color-faint)] underline-offset-[3px] transition-colors hover:decoration-[var(--color-ink)]"
      >
        {label}
      </AppLink>
    );
  });
}

export function RichText({ text }: { text: string }) {
  return text.split("`").map((part, index) =>
    index % 2 === 1 ? (
      <code
        key={index}
        className="bg-raised text-ink rounded-[5px] px-[5px] py-0.5 font-mono text-[0.86em] break-words shadow-[inset_0_0_0_0.5px_var(--color-line)]"
      >
        {part}
      </code>
    ) : (
      <Links key={index} text={part} />
    ),
  );
}
