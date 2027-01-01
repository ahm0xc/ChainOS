import * as React from "react";

import { Showcase } from "~/components/design-system/showcase";
import { SectionHeading } from "~/components/design-system/token-sections";
import { Button } from "~/components/ui/button";
import { ChainosMascot } from "~/components/ui/chainos-mascot";
import { type MascotMood, mascotMoods, mascotPoses } from "~/components/ui/chainos-mascot-moods";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "~/components/ui/code-block";
import { Label } from "~/components/ui/label";
import { Slider } from "~/components/ui/slider";
import { Switch } from "~/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";

function MascotPlayground() {
  const [mood, setMood] = React.useState<MascotMood>("wave");
  const [crop, setCrop] = React.useState<"full" | "head">("full");
  const [size, setSize] = React.useState(280);
  const [animated, setAnimated] = React.useState(true);
  const [interactive, setInteractive] = React.useState(true);

  const code = [
    "<ChainosMascot",
    `mood="${mood}"`,
    `size={${size}}`,
    crop === "head" && 'crop="head"',
    !animated && "animated={false}",
    interactive && "interactive",
    "/>",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Showcase title="Playground" span={3} align="stretch" className="p-0">
      <div className="grid grow lg:grid-cols-[1fr_340px]">
        <div className="bg-surface-canvas flex min-h-[380px] min-w-0 items-center justify-center overflow-hidden p-6">
          <ChainosMascot
            mood={mood}
            size={size}
            crop={crop}
            animated={animated}
            interactive={interactive}
          />
        </div>
        <div className="border-edge-tray-panel flex min-w-0 flex-col gap-5 border-t-[0.5px] p-5 lg:border-t-0 lg:border-l-[0.5px]">
          <div role="group" aria-label="Mood" className="flex flex-wrap gap-1.5">
            {mascotMoods.map((name) => (
              <Button
                key={name}
                size="sm"
                variant={name === mood ? "secondary" : "ghost"}
                aria-pressed={name === mood}
                onClick={() => setMood(name)}
              >
                {name}
              </Button>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <Label>Size</Label>
              <span className="text-fg-tertiary font-mono text-[12px]/4">{size}px</span>
            </div>
            <Slider
              aria-label="Size"
              min={24}
              max={320}
              value={[size]}
              onValueChange={(value) => setSize(Array.isArray(value) ? value[0] : value)}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label>Crop</Label>
            <Tabs
              value={crop}
              onValueChange={(value) => setCrop(value === "head" ? "head" : "full")}
            >
              <TabsList aria-label="Crop">
                <TabsTrigger value="full">Full</TabsTrigger>
                <TabsTrigger value="head">Head</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="mascot-animated">Animated</Label>
            <Switch id="mascot-animated" checked={animated} onCheckedChange={setAnimated} />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="mascot-interactive">Follows the cursor</Label>
            <Switch
              id="mascot-interactive"
              checked={interactive}
              disabled={!animated}
              onCheckedChange={setInteractive}
            />
          </div>
          <CodeBlock size="sm" className="mt-auto">
            <CodeBlockActions>
              <CodeBlockCopyButton value={code} />
            </CodeBlockActions>
            <CodeBlockContent wrap>{code}</CodeBlockContent>
          </CodeBlock>
        </div>
      </div>
    </Showcase>
  );
}

function MascotSection() {
  return (
    <section id="mascot" className="flex scroll-mt-6 flex-col">
      <SectionHeading
        title="Mascot"
        description="One robot, fourteen moods. It speaks with its eyes and hands, and moves between moods when the mood prop changes."
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <MascotPlayground />
        <Showcase title="Moods" span={3} align="stretch">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
            {mascotMoods.map((mood) => (
              <div key={mood} className="flex flex-col items-center gap-2">
                <ChainosMascot mood={mood} size={148} />
                <span className="text-fg-primary text-[12px]/4 font-medium">
                  {mascotPoses[mood].label}
                </span>
                <span className="text-fg-muted font-mono text-[11px]/4">{mood}</span>
              </div>
            ))}
          </div>
        </Showcase>
        <Showcase title="Sizes" span={3}>
          <div className="flex flex-wrap items-end justify-center gap-x-10 gap-y-6">
            {[20, 24, 32, 48].map((size) => (
              <div key={size} className="flex flex-col items-center gap-2">
                <ChainosMascot size={size} crop="head" />
                <span className="text-fg-muted font-mono text-[11px]/4">{size}px head</span>
              </div>
            ))}
            {[64, 96, 160].map((size) => (
              <div key={size} className="flex flex-col items-center gap-2">
                <ChainosMascot size={size} />
                <span className="text-fg-muted font-mono text-[11px]/4">{size}px full</span>
              </div>
            ))}
          </div>
        </Showcase>
      </div>
    </section>
  );
}

export { MascotSection };
