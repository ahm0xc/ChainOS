import { MonitorIcon as MonitorBoldIcon } from "@solar-icons/react/bold/monitor";
import { MoonIcon as MoonBoldIcon } from "@solar-icons/react/bold/moon";
import { SunIcon as SunBoldIcon } from "@solar-icons/react/bold/sun";
import { createFileRoute } from "@tanstack/react-router";
import * as React from "react";

import { BrandShowcase } from "~/components/design-system/showcase-brand";
import { ControlShowcases } from "~/components/design-system/showcase-controls";
import { MascotSection } from "~/components/design-system/showcase-mascot";
import { OverlayShowcases } from "~/components/design-system/showcase-overlays";
import { SurfaceShowcases } from "~/components/design-system/showcase-surfaces";
import {
  ColorTokens,
  SectionHeading,
  ShapeTokens,
  TypographyTokens,
} from "~/components/design-system/token-sections";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/(public)/design-system")({
  head: () => ({ meta: [{ title: "Design system · Chainos" }] }),
  component: DesignSystem,
});

const sections = [
  { id: "brand", label: "Brand" },
  { id: "mascot", label: "Mascot" },
  { id: "colors", label: "Colour" },
  { id: "typography", label: "Typography" },
  { id: "shape", label: "Radius and elevation" },
  { id: "components", label: "Components" },
];

function DesignSystem() {
  const [theme, setTheme] = React.useState<"dark" | "light" | "system">("dark");
  const [resolvedTheme, setResolvedTheme] = React.useState<"dark" | "light">("dark");

  React.useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

    function syncTheme() {
      const nextTheme = theme === "system" ? (systemTheme.matches ? "dark" : "light") : theme;
      document.documentElement.classList.toggle("dark", nextTheme === "dark");
      setResolvedTheme(nextTheme);
    }

    syncTheme();

    if (theme !== "system") {
      return;
    }

    systemTheme.addEventListener("change", syncTheme);
    return () => systemTheme.removeEventListener("change", syncTheme);
  }, [theme]);

  function changeTheme(next: string) {
    if (next === "dark" || next === "light" || next === "system") {
      setTheme(next);
    }
  }

  return (
    <div className="bg-surface-main text-fg-secondary min-h-svh">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col px-5 pt-8 pb-24 sm:px-10 lg:pt-12">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-7">
          <div className="flex flex-col gap-1">
            <h1 className="text-fg-primary text-[20px]/7 font-medium tracking-[-0.015em]">
              Design system
            </h1>
            <p className="text-fg-tertiary max-w-[62ch] text-[13px]/5 tracking-[-0.005em]">
              The tokens and components Chainos is built from. Dense, quiet and dark first, with
              hairline edges and one blue for the thing you do next.
            </p>
          </div>
          <Tabs value={theme} onValueChange={changeTheme}>
            <TabsList aria-label="Theme">
              <TabsTrigger value="dark">
                <MoonBoldIcon />
                Dark
              </TabsTrigger>
              <TabsTrigger value="light">
                <SunBoldIcon />
                Light
              </TabsTrigger>
              <TabsTrigger value="system">
                <MonitorBoldIcon />
                System
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </header>

        <nav
          aria-label="Sections"
          className="border-edge-tabs bg-surface-main sticky top-0 z-10 flex flex-wrap gap-1 border-t-[0.5px] py-3"
        >
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="text-fg-tertiary hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-ring flex h-7 items-center rounded-[7px] px-2.5 text-[13px]/5 tracking-[-0.005em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {section.label}
            </a>
          ))}
        </nav>

        <div className="flex flex-col gap-14">
          <section id="brand" className="flex scroll-mt-6 flex-col">
            <SectionHeading
              title="Brand"
              description="The Chainos mark scales proportionally and uses its theme-aware brand colour."
            />
            <div className="max-w-md">
              <BrandShowcase />
            </div>
          </section>
          <MascotSection />
          <ColorTokens key={resolvedTheme} />
          <TypographyTokens />
          <ShapeTokens />
          <section id="components" className="flex scroll-mt-6 flex-col">
            <SectionHeading
              title="Components"
              description="Every component in components/ui, shown with the content it is meant to hold."
            />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <ControlShowcases />
              <OverlayShowcases />
              <SurfaceShowcases />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
