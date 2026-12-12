import { Container } from "./container.tsx";

const tints = {
  deep: "bg-tint-deep",
  pale: "bg-tint-pale",
};

export function FeatureBlock({
  id,
  title,
  lead,
  screen,
  alt,
  tint,
  focus,
  points,
}: {
  id: string;
  title: string;
  lead: string;
  screen: string;
  alt: string;
  tint: keyof typeof tints;
  focus: { x: number; y: number; zoom: number };
  points: { title: string; body: string }[];
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="py-16 sm:py-24">
      <Container>
        <h2
          id={`${id}-title`}
          className="text-[26px]/8 font-medium tracking-[-0.02em] sm:text-[32px]/10"
        >
          {title}
        </h2>
        <p className="text-muted mt-5 max-w-[620px] text-[17px]/7 sm:text-[19px]/7">{lead}</p>
        <div className="mt-10 grid gap-x-9 gap-y-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className={`aspect-[83/59] rounded-[10px] p-6 sm:p-10 ${tints[tint]}`}>
            <div className="relative h-full overflow-hidden rounded-[8px] shadow-[0_0_0_0.5px_var(--color-line),0_24px_60px_rgb(0_0_0/0.35)]">
              <img
                src={screen}
                width={1600}
                height={901}
                alt={alt}
                loading="lazy"
                decoding="async"
                className="absolute top-1/2 left-1/2 max-w-none"
                style={{
                  width: `${focus.zoom * 100}%`,
                  transform: `translate(${-focus.x * 100}%, ${-focus.y * 100}%)`,
                }}
              />
            </div>
          </div>
          <div className="flex flex-col gap-7 sm:grid sm:grid-cols-2 lg:flex">
            {points.map((point) => (
              <div key={point.title}>
                <h3 className="text-[15px]/6 font-semibold tracking-[-0.01em]">{point.title}</h3>
                <p className="text-muted mt-1 text-[14px]/[22px]">{point.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
