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
      part
    ),
  );
}
