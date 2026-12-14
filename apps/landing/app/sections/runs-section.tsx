import { FeatureBlock } from "../components/feature-block.tsx";
import { runs } from "../content.ts";
import { RunsDemo } from "./runs-demo.tsx";

export function RunsSection() {
  return (
    <FeatureBlock
      id="runs"
      title={runs.title}
      lead={runs.lead}
      tint="deep"
      layout="below"
      points={runs.cards}
    >
      <RunsDemo />
    </FeatureBlock>
  );
}
