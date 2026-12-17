import { useMemo } from "react";

import { CodeInput } from "~/components/ui/code-input";
import { expressionExtensions } from "~/lib/expressions/editor";
import type { ScopeSource } from "~/lib/expressions/scope";

export function ExpressionField({
  id,
  value,
  onChange,
  scope,
  variant = "line",
  language = "template",
  rows,
  placeholder,
  disabled,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  scope: ScopeSource;
  variant?: "line" | "text" | "code";
  language?: "template" | "code";
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const extensions = useMemo(() => expressionExtensions(language, scope), [language, scope]);
  return (
    <CodeInput
      id={id}
      value={value}
      onChange={onChange}
      variant={variant}
      rows={rows}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      extensions={extensions}
      className={className}
    />
  );
}
