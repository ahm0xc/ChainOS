import { FeatureBlock } from "../components/feature-block.tsx";
import { editor } from "../content.ts";

export function EditorSection() {
  return (
    <FeatureBlock
      id="editor"
      title={editor.title}
      lead={editor.lead}
      screen={editor.screen}
      alt={editor.alt}
      tint="deep"
      focus={editor.focus}
      points={editor.points}
    />
  );
}
