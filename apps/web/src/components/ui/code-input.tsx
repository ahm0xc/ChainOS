import {
  acceptCompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { lintKeymap } from "@codemirror/lint";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderOf, tooltips } from "@codemirror/view";
import { cn } from "cn";
import * as React from "react";

type CodeInputVariant = "line" | "text" | "code";

const external = Annotation.define<boolean>();
const noExtensions: Extension[] = [];

const tooltipSurface = {
  backgroundColor: "var(--surface-menu)",
  border: "0.5px solid var(--edge-strong)",
  borderRadius: "12px",
  boxShadow: "var(--shadow-menu-value)",
  color: "var(--fg-secondary)",
  fontFamily: "var(--font-sans)",
  fontSize: "12.5px",
  lineHeight: "18px",
  overflow: "hidden",
};

const theme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--fg-primary)", fontSize: "12.5px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "20px",
    scrollbarWidth: "thin",
  },
  ".cm-content": { padding: "7.5px 0", caretColor: "var(--fg-primary)" },
  ".cm-line": { padding: "0 10px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg-primary)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "color-mix(in srgb, var(--primary) 35%, transparent)" },
  ".cm-placeholder": { color: "var(--fg-faint)" },
  ".cm-x-expression": {
    backgroundColor: "var(--brand-bg)",
    borderRadius: "4px",
    padding: "1px 0",
  },
  ".cm-x-brace": { color: "var(--brand-strong)" },
  ".cm-lintRange": { backgroundImage: "none", paddingBottom: "0" },
  ".cm-lintRange-error": {
    textDecoration: "underline wavy var(--status-down)",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-warning": {
    textDecoration: "underline wavy var(--status-pending)",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-info": {
    textDecoration: "underline dotted var(--fg-muted)",
    textUnderlineOffset: "3px",
  },
  ".cm-tooltip": tooltipSurface,
  ".cm-tooltip.cm-tooltip-autocomplete": { overflow: "visible" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    borderRadius: "12px",
    fontFamily: "var(--font-mono)",
    maxHeight: "264px",
    minWidth: "240px",
    maxWidth: "420px",
    padding: "6px",
    scrollbarWidth: "thin",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    height: "28px",
    padding: "0 8px 0 6px",
    borderRadius: "7px",
    lineHeight: "20px",
    color: "var(--fg-secondary)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--surface-raised)",
    color: "var(--fg-primary)",
  },
  ".cm-x-badge": {
    flex: "none",
    width: "30px",
    fontSize: "10.5px",
    textAlign: "center",
    color: "var(--fg-muted)",
    backgroundColor: "var(--surface-badge)",
    borderRadius: "4px",
    lineHeight: "16px",
  },
  ".cm-completionLabel": { flex: "none" },
  ".cm-completionMatchedText": {
    textDecoration: "none",
    color: "var(--brand-strong)",
    fontWeight: "600",
  },
  ".cm-completionDetail": {
    marginLeft: "auto",
    paddingLeft: "16px",
    fontStyle: "normal",
    color: "var(--fg-muted)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-tooltip.cm-completionInfo": {
    ...tooltipSurface,
    margin: "0 6px",
    padding: "0",
    width: "max-content",
    maxWidth: "300px",
  },
  ".cm-tooltip-hover": { maxWidth: "320px" },
  ".cm-x-info": { display: "flex", flexDirection: "column", gap: "6px", padding: "10px 12px" },
  ".cm-x-info-head": { display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" },
  ".cm-x-info-title": {
    fontFamily: "var(--font-mono)",
    fontWeight: "500",
    color: "var(--fg-primary)",
    overflowWrap: "anywhere",
  },
  ".cm-x-info-type": { fontFamily: "var(--font-mono)", color: "var(--fg-muted)" },
  ".cm-x-info-text": { margin: "0", color: "var(--fg-secondary)" },
  ".cm-x-info-note": { margin: "0", color: "var(--fg-muted)" },
  ".cm-x-info-value": {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    paddingTop: "6px",
    borderTop: "0.5px solid var(--edge-row)",
  },
  ".cm-x-info-caption": { fontSize: "11.5px", color: "var(--fg-muted)" },
  ".cm-x-info-code": {
    fontFamily: "var(--font-mono)",
    color: "var(--fg-primary)",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  },
  ".cm-tooltip-lint": { maxWidth: "320px" },
  ".cm-diagnostic": {
    padding: "8px 12px",
    borderLeft: "none",
    marginLeft: "0",
    color: "var(--fg-secondary)",
    whiteSpace: "normal",
  },
  ".cm-diagnostic + .cm-diagnostic": { borderTop: "0.5px solid var(--edge-row)" },
  ".cm-diagnostic-error": { color: "var(--status-down)" },
});

// A one-line field keeps pasted text on one line by turning line breaks into spaces.
const singleLine = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.docChanged || transaction.newDoc.lines < 2) return transaction;
  const flatten = (text: string) => text.replace(/\s*\n\s*/g, " ");
  const head = transaction.newSelection.main.head;
  const text = flatten(transaction.newDoc.toString());
  return {
    changes: { from: 0, to: transaction.startState.doc.length, insert: text },
    selection: { anchor: flatten(transaction.newDoc.sliceString(0, head)).length },
    annotations: transaction.annotation(external) ? [external.of(true)] : [],
  };
});

function layoutOf(variant: CodeInputVariant): Extension[] {
  if (variant === "line") {
    return [
      singleLine,
      keymap.of([
        { key: "Enter", run: (view) => acceptCompletion(view) || true },
        { key: "Tab", run: acceptCompletion },
      ]),
      EditorView.theme({
        ".cm-content": { padding: "5.5px 0" },
        ".cm-scroller": { overflowX: "auto", scrollbarWidth: "none" },
      }),
    ];
  }
  return [
    keymap.of([{ key: "Tab", run: acceptCompletion }, indentWithTab]),
    variant === "text" ? EditorView.lineWrapping : [],
  ];
}

function CodeInput({
  id,
  value,
  onChange,
  variant = "line",
  rows,
  placeholder,
  disabled = false,
  autoFocus = false,
  extensions = noExtensions,
  className,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  variant?: CodeInputVariant;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  extensions?: Extension[];
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const onChangeRef = React.useRef(onChange);
  const emittedRef = React.useRef<string[]>([]);
  const autoFocusRef = React.useRef(autoFocus);
  const [slots] = React.useState(() => ({
    extras: new Compartment(),
    access: new Compartment(),
    hint: new Compartment(),
    layout: new Compartment(),
    attributes: new Compartment(),
  }));

  React.useEffect(() => {
    onChangeRef.current = onChange;
  });

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // Inside a dialog, tooltips must stay in the dialog: a click on one outside it would close the dialog.
    const tooltipParent =
      host.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? document.body;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        extensions: [
          history(),
          closeBrackets(),
          indentUnit.of("  "),
          tooltips({ parent: tooltipParent, position: "fixed" }),
          slots.layout.of([]),
          keymap.of([
            // Escape closes an open suggestion list without reaching a dialog around the field.
            { key: "Escape", run: closeCompletion, stopPropagation: true },
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...lintKeymap,
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          theme,
          slots.extras.of([]),
          slots.access.of([]),
          slots.hint.of([]),
          slots.attributes.of([]),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.some((transaction) => transaction.annotation(external))) return;
            const text = update.state.doc.toString();
            emittedRef.current.push(text);
            onChangeRef.current(text);
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (autoFocusRef.current) view.focus();
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [slots]);

  // A value that this field sent out itself comes back a render or two later.
  // Only a value it did not send is written into the document.
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const echo = emittedRef.current.indexOf(value);
    if (echo !== -1) {
      emittedRef.current.splice(0, echo + 1);
      return;
    }
    emittedRef.current = [];
    if (view.state.doc.toString() === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: [external.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  React.useEffect(() => {
    viewRef.current?.dispatch({ effects: slots.extras.reconfigure(extensions) });
  }, [extensions, slots]);

  React.useEffect(() => {
    viewRef.current?.dispatch({ effects: slots.layout.reconfigure(layoutOf(variant)) });
  }, [variant, slots]);

  React.useEffect(() => {
    viewRef.current?.dispatch({
      effects: slots.access.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    });
  }, [disabled, slots]);

  React.useEffect(() => {
    viewRef.current?.dispatch({
      effects: slots.hint.reconfigure(placeholder ? placeholderOf(placeholder) : []),
    });
  }, [placeholder, slots]);

  React.useEffect(() => {
    viewRef.current?.dispatch({
      effects: slots.attributes.reconfigure(
        EditorView.contentAttributes.of({
          ...(id ? { id } : {}),
          ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
          "aria-multiline": variant === "line" ? "false" : "true",
          spellcheck: "false",
          autocapitalize: "off",
          autocorrect: "off",
        }),
      ),
    });
  }, [id, ariaLabel, variant, slots]);

  return (
    <div
      ref={hostRef}
      data-slot="code-input"
      data-variant={variant}
      data-disabled={disabled || undefined}
      aria-invalid={ariaInvalid}
      style={rows ? { minHeight: `${rows * 20 + 16}px` } : undefined}
      className={cn(
        "w-full min-w-0 cursor-text overflow-hidden rounded-[7px] border-[0.5px] border-edge-field bg-surface-field text-fg-primary shadow-field transition-[border-color,box-shadow] hover:border-edge-checkbox focus-within:border-edge-checkbox-hover focus-within:ring-[3px] focus-within:ring-ring/15 data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/15 data-[variant=line]:h-8 data-[variant=text]:min-h-16 data-[variant=code]:min-h-48 flex flex-col [&_.cm-editor]:max-h-[420px] [&_.cm-editor]:min-h-0 [&_.cm-editor]:flex-1",
        className,
      )}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        viewRef.current?.focus();
      }}
    />
  );
}

export { CodeInput };
