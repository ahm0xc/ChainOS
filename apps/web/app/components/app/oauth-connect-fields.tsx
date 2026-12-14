import { useState } from "react";

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "#app/components/ui/code-block";
import { Field, FieldContent, FieldDescription, FieldLabel } from "#app/components/ui/field";
import { Switch } from "#app/components/ui/switch";
import { Textarea } from "#app/components/ui/textarea";

export function RedirectUriField({
  redirectUri,
  apiName,
}: {
  redirectUri: string;
  apiName: string;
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
        In Google Cloud, open APIs & Services, then Credentials, create an OAuth client of type Web
        application, and add this under Authorized redirect URIs. Enable the {apiName} in the API
        Library too.
      </FieldDescription>
    </Field>
  );
}

export function ScopeFields({
  idPrefix,
  defaultScopes,
  initialScopes,
}: {
  idPrefix: string;
  defaultScopes: string[];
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
            One scope per line. The openid and email scopes are always added.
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
