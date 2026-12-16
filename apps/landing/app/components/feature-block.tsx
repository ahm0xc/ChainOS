import { Island } from "@hamur/adapter-react";
import type { ReactNode } from "react";

import Reveal from "#app/islands/html/reveal";

import { Container } from "./container.tsx";

const tints = {
  deep: "bg-tint-deep",
  pale: "bg-tint-pale",
};

const layouts = {
  right: { grid: "lg:grid-cols-[minmax(0,1fr)_300px]", points: "sm:grid-cols-2 lg:flex" },
  left: {
    grid: "lg:grid-cols-[300px_minmax(0,1fr)]",
    points: "sm:grid-cols-2 lg:order-first lg:flex",
  },
  below: { grid: "", points: "sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-9" },
};

export function FeatureBlock({
  id,
  title,
  lead,
  tint,
  layout,
  points,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  tint: keyof typeof tints;
  layout: keyof typeof layouts;
  points: { title: string; body: string }[];
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="py-16 sm:py-24">
      <Container>
        <h2
          id={`${id}-title`}
          className="text-[26px]/8 font-medium tracking-[-0.02em] text-balance sm:text-[32px]/10"
        >
          {title}
        </h2>
        <p className="text-muted mt-5 max-w-[620px] text-[17px]/7 text-pretty sm:text-[19px]/7">
          {lead}
        </p>
        <div className={`mt-10 grid gap-x-9 gap-y-8 ${layouts[layout].grid}`}>
          <div className={`reveal min-w-0 rounded-[10px] p-3 sm:p-8 lg:p-10 ${tints[tint]}`}>
            <Island component={Reveal} props={{ threshold: 0.15 }} on="idle" />
            {children}
          </div>
          <div className={`flex flex-col gap-7 sm:grid ${layouts[layout].points}`}>
            {points.map((point) => (
              <div key={point.title}>
                <h3 className="text-[15px]/6 font-semibold tracking-[-0.01em]">{point.title}</h3>
                <p className="text-muted mt-1 text-[14px]/[22px] text-pretty">{point.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
