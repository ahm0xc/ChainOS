import { CommandBox } from "../components/command-box.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { hero, links } from "../content.ts";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="bg-horizon relative overflow-hidden pt-[132px] sm:pt-[168px]"
    >
      <Container className="relative z-10">
        <div className="grid items-end gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="animate-rise min-w-0">
            <h1
              id="hero-title"
              className="max-w-[660px] text-[40px]/[44px] font-medium tracking-[-0.035em] text-balance sm:text-[64px]/[68px]"
            >
              {hero.title}.
            </h1>
            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-4">
              <LinkButton href={links.mainAction.href} variant="primary">
                {links.mainAction.label}
              </LinkButton>
              <LinkButton href={links.github.href} variant="ghost">
                {links.github.label}
              </LinkButton>
            </div>
          </div>
          <div className="animate-rise min-w-0 [animation-delay:90ms]">
            <p className="text-ink/90 text-[15px]/[26px]">{hero.lead}</p>
            <div className="mt-6">
              <CommandBox command={hero.command} />
            </div>
          </div>
        </div>
      </Container>
      <div className="relative mt-20 sm:mt-28">
        <div className="horizon-glow top-[-120px]" />
        <div className="horizon-ground top-[-50px]" />
        <Container className="relative z-10">
          <div className="animate-rise overflow-hidden rounded-t-[12px] [mask-image:linear-gradient(black_62%,transparent)] shadow-[0_0_0_0.5px_var(--color-line)] [animation-delay:180ms]">
            <img
              src={hero.screen}
              width={1600}
              height={901}
              alt={hero.alt}
              decoding="async"
              fetchPriority="high"
              className="block w-full"
            />
          </div>
        </Container>
      </div>
    </section>
  );
}
