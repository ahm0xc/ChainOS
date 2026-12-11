import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { MonitorIcon, MoonIcon, SunIcon } from "@phosphor-icons/react"

import { BrandShowcase } from "~/components/design-system/showcase-brand"
import { ControlShowcases } from "~/components/design-system/showcase-controls"
import { OverlayShowcases } from "~/components/design-system/showcase-overlays"
import { SurfaceShowcases } from "~/components/design-system/showcase-surfaces"
import {
  ColorTokens,
  SectionHeading,
  ShapeTokens,
  TypographyTokens,
} from "~/components/design-system/token-sections"
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs"

export const Route = createFileRoute("/(public)/design-system")({
  head: () => ({ meta: [{ title: "Design system · Chainos" }] }),
  component: DesignSystem,
})

const sections = [
  { id: "brand", label: "Brand" },
  { id: "colors", label: "Colour" },
  { id: "typography", label: "Typography" },
  { id: "shape", label: "Radius and elevation" },
  { id: "components", label: "Components" },
]

function DesignSystem() {
  const [theme, setTheme] = React.useState<"dark" | "light" | "system">("dark")
  const [resolvedTheme, setResolvedTheme] = React.useState<"dark" | "light">(
    "dark"
  )

  React.useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")

    function syncTheme() {
      const nextTheme =
        theme === "system" ? (systemTheme.matches ? "dark" : "light") : theme
      document.documentElement.classList.toggle("dark", nextTheme === "dark")
      setResolvedTheme(nextTheme)
    }

    syncTheme()

    if (theme !== "system") {
      return
    }

    systemTheme.addEventListener("change", syncTheme)
    return () => systemTheme.removeEventListener("change", syncTheme)
  }, [theme])

  function changeTheme(next: string) {
    if (next === "dark" || next === "light" || next === "system") {
      setTheme(next)
    }
  }

  return (
    <div className="min-h-svh bg-surface-main text-fg-secondary">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col px-5 pt-8 pb-24 sm:px-10 lg:pt-12">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-7">
          <div className="flex flex-col gap-1">
            <h1 className="text-[20px]/7 font-medium tracking-[-0.015em] text-fg-primary">
              Design system
            </h1>
            <p className="max-w-[62ch] text-[13px]/5 tracking-[-0.005em] text-fg-tertiary">
              The tokens and components Chainos is built from. Dense, quiet
              and dark first, with hairline edges and one blue for the thing
              you do next.
            </p>
          </div>
          <Tabs value={theme} onValueChange={changeTheme}>
            <TabsList aria-label="Theme">
              <TabsTrigger value="dark">
                <MoonIcon weight="fill" />
                Dark
              </TabsTrigger>
              <TabsTrigger value="light">
                <SunIcon weight="fill" />
                Light
              </TabsTrigger>
              <TabsTrigger value="system">
                <MonitorIcon weight="fill" />
                System
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </header>

        <nav
          aria-label="Sections"
          className="sticky top-0 z-10 flex flex-wrap gap-1 border-t-[0.5px] border-edge-tabs bg-surface-main py-3"
        >
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="flex h-7 items-center rounded-[7px] px-2.5 text-[13px]/5 tracking-[-0.005em] text-fg-tertiary transition-colors duration-150 hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
  )
}
