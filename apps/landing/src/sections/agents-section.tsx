import { FeatureBlock } from "../components/feature-block.tsx";
import { agents } from "../content.ts";

export function AgentsSection() {
  return (
    <FeatureBlock
      id="agents"
      title={agents.title}
      lead={agents.lead}
      screen={agents.screen}
      alt={agents.alt}
      tint="pale"
      focus={agents.focus}
      points={agents.steps}
    />
  );
}
