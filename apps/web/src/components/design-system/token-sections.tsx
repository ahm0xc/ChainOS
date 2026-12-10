import {
  colorGroups,
  radii,
  shadows,
  typeScale,
} from "~/components/design-system/token-data"

function writeComputedValue(token: string) {
  return (element: HTMLElement | null) => {
    if (!element) {
      return
    }
    element.textContent = getComputedStyle(element)
      .getPropertyValue(`--${token}`)
      .trim()
  }
}

function SectionHeading({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <header className="flex flex-col gap-1 border-t-[0.5px] border-edge-tabs pt-7 pb-5">
      <h2 className="text-[20px]/7 font-medium tracking-[-0.015em] text-fg-primary">
        {title}
      </h2>
      <p className="max-w-[60ch] text-[13px]/5 tracking-[-0.005em] text-fg-tertiary">
        {description}
      </p>
    </header>
  )
}

function Swatch({ token }: { token: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        className="h-14 rounded-[8px] border-[0.5px] border-edge-strong shadow-card"
        style={{ backgroundColor: `var(--${token})` }}
      />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-[12.5px]/[18px] font-medium tracking-[-0.005em] text-fg-primary">
          {token}
        </span>
        <span
          ref={writeComputedValue(token)}
          className="truncate font-mono text-[11px]/4 text-fg-muted"
        />
      </div>
    </div>
  )
}

function ColorTokens() {
  return (
    <section id="colors" className="flex scroll-mt-6 flex-col">
      <SectionHeading
        title="Colour"
        description="Neutral greys carry the interface. One blue marks the action, and status colours only appear where something has a state."
      />
      <div className="flex flex-col gap-8">
        {colorGroups.map((group) => (
          <div
            key={group.title}
            className="grid gap-x-10 gap-y-3 lg:grid-cols-[200px_1fr]"
          >
            <div className="flex flex-col gap-0.5">
              <h3 className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
                {group.title}
              </h3>
              <p className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
                {group.description}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 xl:grid-cols-6">
              {group.tokens.map((token) => (
                <Swatch key={token} token={token} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Typeface({
  name,
  role,
  className,
}: {
  name: string
  role: string
  className: string
}) {
  return (
    <div className="flex flex-col rounded-[14px] border-[0.5px] border-edge-tray bg-surface-tray px-[5px] pb-[5px] shadow-card">
      <div className="flex min-h-[43px] items-center gap-2 px-[13px]">
        <span className="text-[13px]/5 font-medium tracking-[-0.005em] text-fg-primary">
          {name}
        </span>
        <span className="text-[13px]/5 tracking-[-0.005em] text-fg-muted">
          {role}
        </span>
      </div>
      <div
        className={`flex flex-col gap-5 rounded-[10px] border-[0.5px] border-edge-tray-panel bg-surface-tray-panel p-6 shadow-tray-panel ${className}`}
      >
        <span className="text-[72px]/[72px] font-medium tracking-[-0.04em] text-fg-primary">
          Aa
        </span>
        <div className="flex flex-col gap-1 text-[15px]/6 text-fg-secondary">
          <span className="font-normal">Regular 400 · Deploys in seconds</span>
          <span className="font-medium">Medium 500 · Deploys in seconds</span>
          <span className="font-semibold">
            Semibold 600 · Deploys in seconds
          </span>
        </div>
        <span className="text-[13px]/5 break-all text-fg-muted">
          ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789
        </span>
      </div>
    </div>
  )
}

function TypographyTokens() {
  return (
    <section id="typography" className="flex scroll-mt-6 flex-col">
      <SectionHeading
        title="Typography"
        description="Geist for everything you read, Geist Mono for anything you might copy. Sizes are small and tracking tightens as they grow."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Typeface name="Geist" role="Interface and headings" className="" />
        <Typeface
          name="Geist Mono"
          role="Code, addresses, shortcuts"
          className="font-mono"
        />
      </div>
      <div className="mt-6 flex flex-col">
        {typeScale.map((step) => (
          <div
            key={step.name}
            className="grid items-baseline gap-x-6 gap-y-1 border-b-[0.5px] border-edge-row py-4 last:border-b-0 md:grid-cols-[200px_1fr]"
          >
            <div className="flex flex-col">
              <span className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
                {step.name}
              </span>
              <span className="text-[12.5px]/[18px] text-fg-tertiary">
                {step.usage}
              </span>
              <span className="font-mono text-[11px]/4 text-fg-muted">
                {step.spec}
              </span>
            </div>
            <span
              className={`min-w-0 truncate text-fg-primary ${step.className}`}
            >
              {step.sample}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function ShapeTokens() {
  return (
    <section id="shape" className="flex scroll-mt-6 flex-col">
      <SectionHeading
        title="Radius and elevation"
        description="Corners grow with the size of the thing. Depth comes from a hairline edge, a soft drop and an inner highlight."
      />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
        {radii.map((radius) => (
          <div key={radius.px} className="flex flex-col gap-2">
            <div
              className="h-16 border-[0.5px] border-edge-strong bg-surface-raised"
              style={{ borderRadius: radius.px }}
            />
            <div className="flex flex-col">
              <span className="font-mono text-[12px]/4 text-fg-primary">
                {radius.px}px
              </span>
              <span className="text-[12px]/4 text-fg-tertiary">
                {radius.usage}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-3 gap-y-6 rounded-[14px] border-[0.5px] border-edge-tray bg-surface-canvas p-6 sm:grid-cols-3 lg:grid-cols-6">
        {shadows.map((shadow) => (
          <div key={shadow.name} className="flex flex-col gap-3">
            <div
              className={`h-16 rounded-[10px] bg-surface-card ${shadow.className}`}
            />
            <div className="flex flex-col">
              <span className="font-mono text-[12px]/4 text-fg-primary">
                {shadow.name}
              </span>
              <span className="text-[12px]/4 text-fg-tertiary">
                {shadow.usage}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export { ColorTokens, SectionHeading, ShapeTokens, TypographyTokens }
