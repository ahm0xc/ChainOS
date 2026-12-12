import { FeatureBlock } from "../components/feature-block.tsx";
import { runs } from "../content.ts";

export function RunsSection() {
  return (
    <FeatureBlock
      id="runs"
      title={runs.title}
      lead={runs.lead}
      screen={runs.screen}
      alt={runs.alt}
      tint="deep"
      focus={runs.focus}
      points={runs.cards}
    />
  );
}
