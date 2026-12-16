import type { PageMeta } from "hamur/app";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { notFound } from "../content.ts";

export const meta = { hydrate: "islands" } satisfies PageMeta;

export default function NotFound() {
  return (
    <main className="pt-40 pb-24 sm:pb-32">
      <Container className="flex flex-col items-start gap-5">
        <p className="text-muted text-[13px]/5 font-medium">{notFound.code}</p>
        <h1 className="text-[30px]/9 font-medium tracking-[-0.025em] sm:text-[38px]/[44px]">
          {notFound.title}
        </h1>
        <p className="text-muted max-w-[420px] text-[15px]/6">{notFound.lead}</p>
        <LinkButton href="/" size="lg" variant="primary" className="mt-2">
          {notFound.action}
        </LinkButton>
      </Container>
    </main>
  );
}
