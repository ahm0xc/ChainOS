import { Showcase } from "~/components/design-system/showcase"
import { ChainosLogo } from "~/components/ui/chainos-logo"

function BrandShowcase() {
  return (
    <Showcase title="Chainos mark">
      <div className="flex items-end justify-center gap-10">
        {[24, 40, 64].map((size) => (
          <div key={size} className="flex flex-col items-center gap-2">
            <ChainosLogo
              width={size}
              height={size}
              className="text-brand-mark"
            />
            <span className="font-mono text-[11px]/4 text-fg-muted">
              {size}px
            </span>
          </div>
        ))}
      </div>
    </Showcase>
  )
}

export { BrandShowcase }
