import { json, jsonParseLinter } from "@codemirror/lang-json";
import { ensureSyntaxTree, syntaxHighlighting } from "@codemirror/language";
import { linter } from "@codemirror/lint";
import type { Diagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";

import { highlightStyle } from "~/lib/expressions/editor";

const fallbackLinter = jsonParseLinter();

function parseError(text: string) {
  try {
    JSON.parse(text);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "That isn’t valid JSON.";
  }
}

function errorRange(text: string, from: number, to: number) {
  if (to > from) return { from, to };
  if (from < text.length && !/\s/.test(text[from])) return { from, to: from + 1 };
  let end = Math.min(from, text.length);
  while (end > 0 && /\s/.test(text[end - 1])) end--;
  return { from: Math.max(0, end - 1), to: Math.max(1, end) };
}

export function jsonDiagnostics(state: EditorState): Diagnostic[] {
  const text = state.doc.toString();
  if (!text.trim()) return [];
  const message = parseError(text);
  if (message === undefined) return [];
  let found: Diagnostic | undefined;
  ensureSyntaxTree(state, state.doc.length, 200)?.iterate({
    enter: (node) => {
      if (found || !node.type.isError) return;
      const range = errorRange(text, node.from, node.to);
      found = { ...range, severity: "error", message };
    },
  });
  return found ? [found] : fallbackLinter({ state } as never);
}

const syntaxErrors = linter((view) => jsonDiagnostics(view.state), { delay: 200 });

const gutterTheme = EditorView.theme({
  ".cm-gutters": {
    backgroundColor: "transparent",
    border: "none",
    color: "var(--fg-faint)",
  },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "28px", padding: "0 4px 0 12px" },
  "&.cm-focused .cm-activeLine": { backgroundColor: "var(--surface-hover)" },
  "&.cm-focused .cm-activeLineGutter": {
    backgroundColor: "var(--surface-hover)",
    color: "var(--fg-secondary)",
  },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
});

export const jsonExtensions = [
  json(),
  syntaxHighlighting(highlightStyle),
  syntaxErrors,
  lineNumbers(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  gutterTheme,
];

export const wrappedJsonExtensions = [...jsonExtensions, EditorView.lineWrapping];
