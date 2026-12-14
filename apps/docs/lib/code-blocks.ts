import type { ContentEntry } from "@hamur/content";
import { ExpressiveCode, ExpressiveCodeTheme, addClassName, loadShikiTheme } from "expressive-code";
import { toHtml } from "expressive-code/hast";
import type { MdNode } from "hamur/markdown";

import { codeLabel } from "./code-label.ts";

let engine: Promise<ExpressiveCode> | undefined;

async function createEngine() {
  const themes = await Promise.all(
    (["github-dark-default", "github-light-default"] as const).map(
      async (name) => new ExpressiveCodeTheme(await loadShikiTheme(name)),
    ),
  );
  return new ExpressiveCode({
    themes,
    plugins: [
      codeLabel(),
      {
        name: "not-content",
        hooks: {
          postprocessRenderedBlock: ({ renderData }) => {
            addClassName(renderData.blockAst, "not-content");
          },
        },
      },
    ],
    defaultProps: { frame: "none" },
    styleOverrides: {
      borderRadius: "0",
      borderWidth: "0",
      codeBackground: "transparent",
      codeFontFamily: "var(--font-mono)",
      codeFontSize: "0.875rem",
      codeLineHeight: "1.625",
      codePaddingBlock: "0.625rem",
      codePaddingInline: "0.75rem",
      uiFontFamily: "var(--font-sans)",
    },
  });
}

function textOf(node: MdNode): string {
  return typeof node === "string"
    ? node
    : node
        .slice(2)
        .map((child) => textOf(child as MdNode))
        .join("");
}

async function render(node: MdNode): Promise<MdNode> {
  if (typeof node === "string") return node;
  const [tag, props, ...children] = node;
  if (tag === "pre") {
    const ec = await (engine ??= createEngine());
    const { renderedGroupAst } = await ec.render({
      code: textOf(node).replace(/\n$/, ""),
      language: typeof props.language === "string" ? props.language : "",
      meta: typeof props.meta === "string" ? props.meta : "",
    });
    return ["code-block", { html: toHtml(renderedGroupAst) }];
  }
  return [tag, props, ...(await Promise.all(children.map(render)))];
}

export async function renderCodeBlocks(entry: ContentEntry) {
  if (!("body" in entry) || !Array.isArray(entry.body)) return entry;
  return { ...entry, body: await render(entry.body as MdNode) };
}
