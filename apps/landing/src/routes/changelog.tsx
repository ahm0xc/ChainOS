import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { changelog, releases } from "../changelog.ts";
import { Container } from "../components/container.tsx";
import { ChangelogEntry } from "../sections/changelog-entry.tsx";

export const Route = createFileRoute("/changelog")({
  component: ChangelogPage,
});

function ChangelogPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = `${changelog.title} · ChainOS`;
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <main id="top" className="pt-32 pb-8 sm:pt-40">
      <Container>
        <header className="animate-rise pb-12 sm:pb-16">
          <h1 className="text-[34px]/10 font-medium tracking-[-0.025em] sm:text-[44px]/[52px]">
            {changelog.title}
          </h1>
          <p className="text-muted mt-4 max-w-[560px] text-[17px]/7 text-pretty">
            {changelog.lead}
          </p>
          <a
            href={changelog.releasesLink.href}
            className="mt-5 inline-flex items-center gap-1.5 text-[13px]/5 font-medium hover:underline"
          >
            {changelog.releasesLink.label}
            <ArrowRightIcon size={13} />
          </a>
        </header>
        <ol>
          {releases.map((release, index) => (
            <ChangelogEntry key={release.version} release={release} latest={index === 0} />
          ))}
        </ol>
        <p className="text-faint py-8 text-[13px]/5 shadow-[0_-0.5px_0_var(--color-line)]">
          {changelog.end}
        </p>
      </Container>
    </main>
  );
}
