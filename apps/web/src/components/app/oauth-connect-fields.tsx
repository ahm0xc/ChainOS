import type { OAuthDefinition } from "@repo/engine";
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

export function RedirectUriField({
  redirectUri,
  oauth,
}: {
  redirectUri: string;
  oauth: OAuthDefinition;
}) {
  return (
    <Field>
      <FieldLabel>Redirect URI</FieldLabel>
      <CodeBlock size="sm">
        <CodeBlockContent>{redirectUri}</CodeBlockContent>
        <CodeBlockActions>
          <CodeBlockCopyButton value={redirectUri} />
        </CodeBlockActions>
      </CodeBlock>
      <FieldDescription>
        {oauth.setupHelp ??
          `In Google Cloud, open APIs & Services, then Credentials, create an OAuth client of type Web application, and add this under Authorized redirect URIs. Enable the ${oauth.apiName} in the API Library too.`}
      </FieldDescription>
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
              ? "Every node stays available. A node whose scope you leave out fails with a message when it runs."
              : `Default: ${defaultScopes.join(" ")}`}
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
            One scope per line. {requiredScopes.join(", ")}{" "}
            {requiredScopes.length === 1 ? "is" : "are"} always added.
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
