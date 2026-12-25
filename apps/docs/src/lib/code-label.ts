import type { ExpressiveCodePlugin } from "expressive-code";

export function codeLabel(): ExpressiveCodePlugin {
  return {
    name: "code-label",
    hooks: {
      postprocessRenderedBlock: ({ codeBlock, renderData }) => {
        const { title } = codeBlock.props;
        if (typeof title === "string" && title) {
          renderData.blockAst.properties["data-label"] = title;
        }
      },
    },
  };
}
