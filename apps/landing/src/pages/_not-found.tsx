import { ChainosMascot } from "../components/chainos-mascot.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { notFound } from "../content.ts";

export default function NotFound() {
  return (
    <main className="pt-40 pb-24 sm:pb-32">
      <Container className="relative flex flex-col items-start gap-5">
        <ChainosMascot
          mood="searching"
          size="clamp(200px, 30vw, 380px)"
          className="-my-8 -ml-6 lg:absolute lg:top-1/2 lg:right-12 lg:m-0 lg:-translate-y-1/2"
        />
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
