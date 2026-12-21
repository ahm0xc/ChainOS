import { FeatureBlock } from "../components/feature-block.tsx";
import { agents } from "../content.ts";
import AgentsDemo from "../islands/agents-demo.tsx";

export function AgentsSection() {
  return (
    <FeatureBlock
      id="agents"
      title={agents.title}
      lead={agents.lead}
      tint="pale"
      layout="left"
      points={agents.steps}
      demo={AgentsDemo}
    />
  );
}
