import {
  autocompletion,
  insertBracket,
  pickedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { linter } from "@codemirror/lint";
import type { Diagnostic } from "@codemirror/lint";
import { Facet, Prec } from "@codemirror/state";
import type { EditorState, Extension, Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, hoverTooltip } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { highlightTree, tags } from "@lezer/highlight";
import { templateSpans } from "@repo/engine/expressions";
import type { OutputShape } from "@repo/engine/plugins";

import { parseCode, parseExpression } from "./analyze";
import type { ExpressionScope, ExpressionSource } from "./analyze";
import { typeLabel } from "./members";
import type { ScopeSource } from "./scope";
import { describeAt, problemsIn, suggestionsAt } from "./suggest";
import type { Suggestion } from "./suggest";

type Region = { open: number; bodyFrom: number; bodyTo: number; closed: boolean };

const emptyScope: ExpressionScope = { roots: {}, functions: [], unreachable: {} };
const maxPreviewKeys = 8;
const maxPreviewLength = 220;

export const scopeFacet = Facet.define<ScopeSource, ScopeSource | null>({
  combine: (values) => values[0] ?? null,
});

function scopeIn(state: EditorState) {
  return state.facet(scopeFacet)?.get() ?? emptyScope;
}

export const highlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword], color: "var(--tag-purple)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--tag-green)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--tag-orange)" },
  { tag: [tags.propertyName], color: "var(--tag-blue)" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "var(--tag-indigo)",
  },
  { tag: [tags.comment], color: "var(--fg-muted)", fontStyle: "italic" },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: "var(--fg-tertiary)" },
  { tag: [tags.variableName, tags.definition(tags.variableName)], color: "var(--fg-primary)" },
]);

function regionsOf(text: string): Region[] {
  return templateSpans(text).map((span) => ({
    open: span.open,
    bodyFrom: span.open + 2,
    bodyTo: span.close === -1 ? text.length : span.close,
    closed: span.close !== -1,
  }));
}

function regionAt(text: string, position: number) {
  return (
    regionsOf(text).find(
      (region) => position >= region.bodyFrom && (!region.closed || position <= region.bodyTo),
    ) ?? null
  );
}

function templateSourceAt(text: string, position: number): ExpressionSource | null {
  const region = regionAt(text, position);
  if (!region) return null;
  const end = region.closed ? region.bodyTo : position;
  return parseExpression(text.slice(region.bodyFrom, end), region.bodyFrom);
}

function element(tag: string, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clipped(text: string) {
  return text.length > maxPreviewLength ? `${text.slice(0, maxPreviewLength - 1)}…` : text;
}

function fieldNames(shape: OutputShape) {
  const names = Object.keys(shape.fields ?? {});
  const shown = names.slice(0, maxPreviewKeys).join(", ");
  return names.length > maxPreviewKeys
    ? `${shown}, and ${names.length - maxPreviewKeys} more`
    : shown;
}

function previewOf(shape: OutputShape): { caption: string; text: string } | null {
  if (shape.example !== undefined) {
    return {
      caption: shape.seen ? "Last run" : "Example",
      text: clipped(JSON.stringify(shape.example)),
    };
  }
  if (shape.type === "object" && Object.keys(shape.fields ?? {}).length > 0) {
    return { caption: "Holds", text: fieldNames(shape) };
  }
  if (shape.type === "list" && shape.items?.type === "object") {
    const names = fieldNames(shape.items);
    return names ? { caption: "Each item holds", text: names } : null;
  }
  return null;
}

function notesOf(shape: OutputShape) {
  const notes: string[] = [];
  if (shape.optional) notes.push("Not always there.");
  if (shape.nullable && shape.type !== "null") notes.push("Can be empty.");
  if (shape.open && shape.type === "object") notes.push("Can hold other fields too.");
  return notes.join(" ");
}

function infoPanel(
  title: string,
  detail: string,
  description: string | null,
  shape: OutputShape | null,
) {
  const panel = element("div", "cm-x-info");
  const head = element("div", "cm-x-info-head");
  head.append(element("span", "cm-x-info-title", title));
  if (detail) head.append(element("span", "cm-x-info-type", detail));
  panel.append(head);
  if (description) panel.append(element("p", "cm-x-info-text", description));
  const notes = shape ? notesOf(shape) : "";
  if (notes) panel.append(element("p", "cm-x-info-note", notes));
  const preview = shape ? previewOf(shape) : null;
  if (preview) {
    const box = element("div", "cm-x-info-value");
    box.append(element("span", "cm-x-info-caption", preview.caption));
    box.append(element("code", "cm-x-info-code", preview.text));
    panel.append(box);
  }
  return panel;
}

const kindBadges: Record<Suggestion["kind"], string> = {
  field: "",
  property: "num",
  index: "item",
  method: "fn",
  function: "fn",
  variable: "",
  namespace: "lib",
  keyword: "key",
};

const typeBadges: Record<OutputShape["type"], string> = {
  string: "str",
  number: "num",
  boolean: "bool",
  null: "null",
  object: "obj",
  list: "list",
  unknown: "any",
};

function badgeOf(item: Suggestion) {
  return kindBadges[item.kind] || (item.shape ? typeBadges[item.shape.type] : "any");
}

function completionOf(item: Suggestion): Completion {
  const detail = item.shape ? typeLabel(item.shape) : item.detail;
  return {
    label: item.label,
    detail: item.detail,
    type: badgeOf(item),
    boost: item.boost,
    info: () => infoPanel(item.label, detail, item.description, item.shape),
    apply: (view, completion, from, to) => {
      const start = item.from ?? from;
      const opensCall = item.caretBack > 0;
      const text = opensCall ? item.insert.slice(0, -2) : item.insert;
      view.dispatch({
        changes: { from: start, to, insert: text },
        selection: { anchor: start + text.length },
        annotations: pickedCompletion.of(completion),
        userEvent: "input.complete",
      });
      if (!opensCall) return;
      const end = start + text.length;
      view.dispatch(
        insertBracket(view.state, "(") ?? {
          changes: { from: end, insert: "()" },
          selection: { anchor: end + 1 },
        },
      );
    },
  };
}

function resultOf(
  source: ExpressionSource | null,
  context: CompletionContext,
  options: { keywords: boolean; openOnBlank: boolean },
): CompletionResult | null {
  if (!source) return null;
  const list = suggestionsAt(source, context.pos, scopeIn(context.state), {
    explicit: context.explicit,
    ...options,
  });
  if (!list || list.items.length === 0) return null;
  return {
    from: list.from,
    to: list.to,
    options: list.items.map(completionOf),
    validFor: /^[\w$]*$/,
  };
}

function completions(source: (context: CompletionContext) => CompletionResult | null): Extension {
  return autocompletion({
    override: [source],
    icons: false,
    maxRenderedOptions: 80,
    addToOptions: [
      {
        position: 20,
        render: (completion) => element("span", "cm-x-badge", completion.type ?? ""),
      },
    ],
  });
}

function diagnosticsOf(source: ExpressionSource, scope: ExpressionScope, syntax: boolean) {
  return problemsIn(source, scope, { syntax }).map((problem): Diagnostic => ({
    from: problem.from,
    to: problem.to,
    severity: problem.severity,
    message: problem.message,
  }));
}

function describedTooltip(source: ExpressionSource | null, state: EditorState, position: number) {
  if (!source) return null;
  const found = describeAt(source, position, scopeIn(state));
  if (!found) return null;
  return {
    pos: found.from,
    end: found.to,
    above: true,
    create: () => ({
      dom: infoPanel(found.title, found.detail, found.description, found.shape),
    }),
  };
}

function templateDecorations(view: EditorView): DecorationSet {
  const text = view.state.doc.toString();
  const marks: Range<Decoration>[] = [];
  for (const region of regionsOf(text)) {
    if (!region.closed) {
      marks.push(Decoration.mark({ class: "cm-x-brace" }).range(region.open, region.bodyFrom));
      continue;
    }
    marks.push(Decoration.mark({ class: "cm-x-expression" }).range(region.open, region.bodyTo + 2));
    marks.push(Decoration.mark({ class: "cm-x-brace" }).range(region.open, region.bodyFrom));
    marks.push(Decoration.mark({ class: "cm-x-brace" }).range(region.bodyTo, region.bodyTo + 2));
    if (region.bodyTo === region.bodyFrom) continue;
    const source = parseExpression(text.slice(region.bodyFrom, region.bodyTo), region.bodyFrom);
    highlightTree(source.tree, highlightStyle, (from, to, classes) => {
      const start = Math.max(from + source.shift, region.bodyFrom);
      const end = Math.min(to + source.shift, region.bodyTo);
      if (start < end) marks.push(Decoration.mark({ class: classes }).range(start, end));
    });
  }
  return Decoration.set(marks, true);
}

const templateHighlighting = ViewPlugin.define(
  (view) => {
    const plugin = {
      decorations: templateDecorations(view),
      update: (update: ViewUpdate) => {
        if (update.docChanged) plugin.decorations = templateDecorations(update.view);
      },
    };
    return plugin;
  },
  { decorations: (plugin) => plugin.decorations },
);

function opensMoreThanCloses(text: string) {
  let depth = 0;
  for (const char of text) {
    if (char === "{") depth++;
    else if (char === "}") depth--;
  }
  return depth > 0;
}

// Typing the second { writes {{  }} with the cursor in the middle, so a field
// never holds a half-open expression. Typing the space or the }} that is
// already there moves over it instead of doubling it.
const expressionTyping = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to) return false;
  const doc = view.state.doc.toString();
  const region = regionAt(doc, from);
  if (text === "{") {
    if (region || doc.slice(from - 1, from) !== "{") return false;
    view.dispatch({
      changes: { from, to, insert: doc.slice(from, from + 1) === "}" ? "{  }" : "{  }}" },
      selection: { anchor: from + 2 },
      userEvent: "input.type",
    });
    startCompletion(view);
    return true;
  }
  if (text === " " && region?.closed) {
    const isFresh = doc.slice(region.bodyFrom, region.bodyTo) === "  ";
    if (isFresh && from === region.bodyFrom + 1) return true;
    if (doc.slice(from, region.bodyTo) !== " " || doc.slice(from - 1, from) === " ") return false;
    view.dispatch({ selection: { anchor: from + 1 } });
    return true;
  }
  if (text !== "}") return false;
  if (regionsOf(doc).some((item) => item.closed && from === item.bodyTo + 1)) {
    view.dispatch({ selection: { anchor: from + 1 } });
    return true;
  }
  if (!region?.closed || doc.slice(from, region.bodyTo).trim() !== "") return false;
  if (opensMoreThanCloses(doc.slice(region.bodyFrom, from))) return false;
  view.dispatch({ selection: { anchor: region.bodyTo + 1 } });
  return true;
});

function isBeingTyped(view: EditorView, diagnostic: Diagnostic) {
  return view.hasFocus && diagnostic.to === view.state.selection.main.head;
}

function refreshDiagnostics(update: ViewUpdate) {
  return (
    update.focusChanged ||
    update.selectionSet ||
    update.startState.facet(scopeFacet) !== update.state.facet(scopeFacet)
  );
}

const templateExtensions: Extension[] = [
  syntaxHighlighting(highlightStyle),
  templateHighlighting,
  Prec.high(expressionTyping),
  completions((context) =>
    resultOf(templateSourceAt(context.state.doc.toString(), context.pos), context, {
      keywords: false,
      openOnBlank: true,
    }),
  ),
  hoverTooltip((view, position) =>
    describedTooltip(templateSourceAt(view.state.doc.toString(), position), view.state, position),
  ),
  linter(
    (view) => {
      const text = view.state.doc.toString();
      const scope = scopeIn(view.state);
      const head = view.state.selection.main.head;
      return regionsOf(text).flatMap((region): Diagnostic[] => {
        if (!region.closed) {
          return [
            {
              from: region.open,
              to: region.bodyFrom,
              severity: "warning",
              message: "This {{ is never closed. Add }} after the expression.",
            },
          ];
        }
        const body = text.slice(region.bodyFrom, region.bodyTo);
        if (body.trim() === "") return [];
        const isActive = view.hasFocus && head >= region.bodyFrom && head <= region.bodyTo;
        return diagnosticsOf(parseExpression(body, region.bodyFrom), scope, !isActive).filter(
          (diagnostic) => !isBeingTyped(view, diagnostic),
        );
      });
    },
    { delay: 400, needsRefresh: refreshDiagnostics },
  ),
];

const codeExtensions: Extension[] = [
  javascript(),
  syntaxHighlighting(highlightStyle),
  completions((context) =>
    resultOf(parseCode(context.state.doc.toString()), context, {
      keywords: true,
      openOnBlank: false,
    }),
  ),
  hoverTooltip((view, position) =>
    describedTooltip(parseCode(view.state.doc.toString()), view.state, position),
  ),
  linter(
    (view) =>
      diagnosticsOf(parseCode(view.state.doc.toString()), scopeIn(view.state), false).filter(
        (diagnostic) => !isBeingTyped(view, diagnostic),
      ),
    { delay: 400, needsRefresh: refreshDiagnostics },
  ),
];

export function expressionExtensions(mode: "template" | "code", scope: ScopeSource): Extension[] {
  return [mode === "code" ? codeExtensions : templateExtensions, scopeFacet.of(scope)];
}
