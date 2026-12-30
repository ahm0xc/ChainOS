import { useState } from "react";

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "~/components/ui/code-block";
import { Field, FieldContent, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";

export function RedirectUriField({ redirectUri }: { redirectUri: string }) {
  return (
    <Field>
      <FieldLabel>Redirect URI</FieldLabel>
      <CodeBlock size="sm">
        <CodeBlockContent>{redirectUri}</CodeBlockContent>
        <CodeBlockActions>
          <CodeBlockCopyButton value={redirectUri} />
        </CodeBlockActions>
      </CodeBlock>
      <FieldDescription>Add this as a redirect URI in your OAuth app.</FieldDescription>
    </Field>
  );
}

export function ScopeFields({
  idPrefix,
  defaultScopes,
  requiredScopes,
  initialScopes,
}: {
  idPrefix: string;
  defaultScopes: string[];
  requiredScopes: string[];
  initialScopes: string | null;
}) {
  const [custom, setCustom] = useState(initialScopes !== null);
  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${idPrefix}-custom-scopes`}>Use custom scopes</FieldLabel>
          <FieldDescription>
            {custom
              ? defaultScopes.length > 0
                ? "Every node stays available. A node whose scope you leave out fails with a message when it runs."
                : "The scopes the service is asked for when you sign in."
              : defaultScopes.length > 0
                ? `Default: ${defaultScopes.join(" ")}`
                : "No scopes are requested unless you list them."}
          </FieldDescription>
        </FieldContent>
        <Switch id={`${idPrefix}-custom-scopes`} checked={custom} onCheckedChange={setCustom} />
      </Field>
      {custom ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-scopes`}>Scopes</FieldLabel>
          <Textarea
            id={`${idPrefix}-scopes`}
            name="scopes"
            defaultValue={initialScopes ?? defaultScopes.join("\n")}
            rows={4}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
          <FieldDescription>
            One scope per line.
            {requiredScopes.length > 0
              ? ` ${requiredScopes.join(", ")} ${requiredScopes.length === 1 ? "is" : "are"} always added.`
              : null}
          </FieldDescription>
        </Field>
      ) : null}
    </>
  );
}

export function customScopesOf(form: HTMLFormElement) {
  const value = new FormData(form).get("scopes");
  return value === null ? undefined : String(value);
}
