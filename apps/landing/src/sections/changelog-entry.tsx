import { ArrowRightUpIcon } from "@solar-icons/react/outline/arrow-right-up";

import { changelog } from "../changelog.ts";
import type { ChangelogRelease } from "../changelog.ts";
import { RichText } from "../components/rich-text.tsx";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });

const metaLink =
  "text-muted hover:text-ink inline-flex items-center gap-1 text-[13px]/5 transition-colors";

export function ChangelogEntry({
  release,
  latest,
}: {
  release: ChangelogRelease;
  latest: boolean;
}) {
  const tag = `v${release.version}`;

  return (
    <li
      id={tag}
      className="grid gap-x-16 gap-y-6 py-12 shadow-[0_-0.5px_0_var(--color-line)] sm:py-16 lg:grid-cols-[220px_minmax(0,1fr)]"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 self-start lg:sticky lg:top-24 lg:flex-col lg:items-start lg:gap-y-1.5">
        <div className="flex items-center gap-2.5">
          <a
            href={`#${tag}`}
            className="font-mono text-[15px]/6 font-medium tracking-[-0.01em] hover:underline"
          >
            {tag}
          </a>
          {latest && (
            <span className="bg-ok-soft text-ok rounded-full px-2 text-[11px]/5 font-medium shadow-[inset_0_0_0_0.5px_var(--color-ok-line)]">
              {changelog.latestLabel}
            </span>
          )}
        </div>
        <time dateTime={release.date} className="text-muted text-[13px]/5">
          {dateFormat.format(new Date(release.date))}
        </time>
        <a href={`${changelog.releaseUrl}${tag}`} className={`${metaLink} lg:mt-2.5`}>
          {changelog.releaseLinkLabel}
          <ArrowRightUpIcon size={12} />
        </a>
      </div>

      <article className="min-w-0">
        <h2 className="text-[22px]/7 font-medium tracking-[-0.02em] text-balance sm:text-[26px]/8">
          {release.title}
        </h2>
        <p className="text-soft mt-3 max-w-[660px] text-[16px]/7 text-pretty">{release.summary}</p>

        {release.table && (
          <div className="shadow-control mt-7 max-w-[660px] overflow-x-auto rounded-[10px]">
            <table className="w-full min-w-[420px] border-collapse text-left text-[13px]/5">
              <thead>
                <tr>
                  {release.table.head.map((cell) => (
                    <th key={cell} className="text-muted bg-raised px-4 py-2.5 font-medium">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {release.table.rows.map((row) => (
                  <tr key={row[0]} className="shadow-[0_-0.5px_0_var(--color-line)]">
                    {row.map((cell, index) => (
                      <td
                        key={cell}
                        className={`px-4 py-2.5 ${index === 0 ? "text-code font-mono text-[12.5px]" : "text-soft"}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-8 flex max-w-[760px] flex-col gap-7">
          {release.groups.map((group) => (
            <section
              key={group.label}
              className="grid gap-x-6 gap-y-2.5 sm:grid-cols-[84px_minmax(0,1fr)]"
            >
              <h3 className="text-[13px]/6 font-medium">{group.label}</h3>
              <ul className="flex flex-col gap-2.5">
                {group.items.map((item) => (
                  <li
                    key={item}
                    className="text-soft before:bg-faint relative pl-4 text-[14.5px]/6 text-pretty before:absolute before:top-[11px] before:left-0 before:size-1 before:rounded-full"
                  >
                    <RichText text={item} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {release.note && (
          <div className="bg-raised shadow-control mt-8 max-w-[760px] rounded-[10px] px-4 py-3.5">
            <h3 className="text-[13px]/5 font-medium">{release.note.label}</h3>
            <p className="text-soft mt-1.5 text-[14px]/6 text-pretty">
              <RichText text={release.note.body} />
            </p>
          </div>
        )}

        {release.credit && (
          <p className="text-muted mt-7 text-[13px]/5">
            {changelog.creditLabel}{" "}
            <a href={release.credit.href} className="text-ink hover:underline">
              {release.credit.name}
            </a>
          </p>
        )}
      </article>
    </li>
  );
}
