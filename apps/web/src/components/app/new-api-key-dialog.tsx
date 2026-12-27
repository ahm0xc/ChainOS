import { useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";
import type { FormEvent, ReactElement } from "react";

import { notifyError } from "~/components/app/notify";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "~/components/ui/code-block";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { createApiKey } from "~/lib/api-keys/functions";
import { apiKeyScopes, requiredApiKeyScope } from "~/lib/api-keys/schemas";
import { mcpScopeDetails } from "~/lib/mcp/scopes";
import { invalidatePage } from "~/lib/router/invalidate";

const dayMs = 24 * 60 * 60 * 1000;

const accessOptions = [
  { value: "all", label: "All projects" },
  { value: "chosen", label: "Only the projects I choose" },
];

const expiryOptions = [
  { value: "never", label: "Never" },
  { value: "7", label: "In 7 days" },
  { value: "30", label: "In 30 days" },
  { value: "60", label: "In 60 days" },
  { value: "90", label: "In 90 days" },
  { value: "date", label: "On a date" },
];

const apiScopeHelp: Record<(typeof apiKeyScopes)[number], string> = {
  "chainos:read": "List and read projects, workflows and runs. Every key has this.",
  "chainos:write": "Create, change, duplicate and trash workflows.",
  "chainos:run":
    "Start, cancel, replay and resume runs, publish workflows and turn them on or off.",
};

function expiryOf(choice: string, date: string) {
  if (choice === "never") return null;
  if (choice === "date") return date ? new Date(`${date}T23:59:59`).getTime() : Number.NaN;
  return Date.now() + Number(choice) * dayMs;
}

function CheckRow({
  name,
  value,
  title,
  description,
  locked,
}: {
  name: string;
  value: string;
  title: string;
  description?: string;
  locked?: boolean;
}) {
  return (
    <label className="flex items-start gap-3">
      <Checkbox
        name={name}
        value={value}
        defaultChecked={locked}
        disabled={locked}
        className="mt-0.5"
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
          {title}
        </span>
        {description ? (
          <span className="text-fg-tertiary text-[12.5px]/[18px]">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

export function NewApiKeyDialog({
  trigger,
  projects,
}: {
  trigger: ReactElement;
  projects: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [access, setAccess] = useState("all");
  const [expiry, setExpiry] = useState("never");
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setOpen(next);
    if (next) return;
    setAccess("all");
    setExpiry("never");
    setCreated(null);
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return;
    const chosen = form.getAll("project").map(String);
    if (access === "chosen" && chosen.length === 0) {
      notifyError("Choose a project", new Error("Tick at least one project this key can use."));
      return;
    }
    const expiresAt = expiryOf(expiry, String(form.get("expiresOn") ?? ""));
    if (Number.isNaN(expiresAt)) {
      notifyError("Pick an expiry date", new Error("Choose the day this key stops working."));
      return;
    }
    const scopes = apiKeyScopes.filter(
      (scope) => scope === requiredApiKeyScope || form.getAll("scope").includes(scope),
    );
    startTransition(async () => {
      try {
        const result = await createApiKey({
          data: { name, scopes, projectIds: access === "chosen" ? chosen : null, expiresAt },
        });
        setCreated({ name: result.name, key: result.key });
        await invalidatePage(router);
      } catch (error) {
        notifyError("Couldn’t create the API key", error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        {created ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Copy your API key</DialogTitle>
              <DialogDescription>
                This is the only time {created.name} is shown in full. Store it somewhere safe, such
                as a password manager or your server’s secrets.
              </DialogDescription>
            </DialogHeader>
            <CodeBlock size="sm">
              <CodeBlockActions>
                <CodeBlockCopyButton value={created.key} aria-label="Copy the API key" />
              </CodeBlockActions>
              <CodeBlockContent className="pe-10">
                <CodeBlockLine>{created.key}</CodeBlockLine>
              </CodeBlockContent>
            </CodeBlock>
            <Alert>
              <AlertTitle>Anyone with this key can use your account</AlertTitle>
              <AlertDescription>
                Don’t put it in a web page, an app people download or a public repository. If it
                leaks, delete it here and make a new one.
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <DialogClose render={<Button />}>Done</DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={create} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>New API key</DialogTitle>
              <DialogDescription>
                A key lets a script or another service use your account without signing in.
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="api-key-name">Name</FieldLabel>
              <Input
                id="api-key-name"
                name="name"
                placeholder="Deploy script"
                maxLength={60}
                autoComplete="off"
                required
              />
            </Field>
            <Field>
              <FieldLabel>Permissions</FieldLabel>
              <div className="flex flex-col gap-2.5">
                {apiKeyScopes.map((scope) => (
                  <CheckRow
                    key={scope}
                    name="scope"
                    value={scope}
                    title={mcpScopeDetails[scope].title}
                    description={apiScopeHelp[scope]}
                    locked={scope === requiredApiKeyScope}
                  />
                ))}
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="api-key-access">Projects</FieldLabel>
              <OptionSelect
                id="api-key-access"
                value={access}
                options={accessOptions}
                onChange={setAccess}
              />
              {access === "chosen" ? (
                <div className="flex max-h-40 flex-col gap-2.5 overflow-y-auto py-1">
                  {projects.map((project) => (
                    <CheckRow
                      key={project.id}
                      name="project"
                      value={project.id}
                      title={project.name}
                    />
                  ))}
                </div>
              ) : (
                <FieldDescription>
                  The key can use every project, including ones you create later.
                </FieldDescription>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="api-key-expiry">Expires</FieldLabel>
              <OptionSelect
                id="api-key-expiry"
                value={expiry}
                options={expiryOptions}
                onChange={setExpiry}
              />
              {expiry === "date" ? (
                <Input name="expiresOn" type="date" aria-label="Expiry date" required />
              ) : null}
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
              <Button type="submit" disabled={pending}>
                Create key
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
