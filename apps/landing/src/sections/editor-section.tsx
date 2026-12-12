import { FeatureBlock } from "../components/feature-block.tsx";
import { editor } from "../content.ts";
import { EditorDemo } from "./editor-demo.tsx";

export function EditorSection() {
  return (
    <FeatureBlock
      id="editor"
      title={editor.title}
      lead={editor.lead}
      tint="deep"
      layout="right"
      points={editor.points}
    >
      <EditorDemo />
    </FeatureBlock>
  );
}
