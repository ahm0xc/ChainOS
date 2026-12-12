import { installs } from "@repo/engine/registry";
import type { RegisteredPlugin } from "@repo/engine/registry";
import { useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";
import type { FormEvent } from "react";

import { notifyError, notifySuccess } from "~/components/app/notify";
import {
  RedirectUriField,
  ScopeFields,
  customScopesOf,
} from "~/components/app/oauth-connect-fields";
import { PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { createPlugin, startPluginOAuth, testPlugin } from "~/lib/plugins/functions";

function valuesOf(form: HTMLFormElement, fieldNames: string[]) {
  const data = new FormData(form);
  return Object.fromEntries(
    fieldNames.map((name) => [name, String(data.get(`value-${name}`) ?? "")]),
  );
}

function freeNameOf(label: string, takenNames: string[]) {
  if (!takenNames.includes(label)) return label;
  let count = 2;
  while (takenNames.includes(`${label} ${count}`)) count++;
  return `${label} ${count}`;
}

export function InstallPluginDialog({
  projectId,
  plugin,
  takenNames,
  redirectUri,
  open,
  onOpenChange,
}: {
  projectId: string;
  plugin: RegisteredPlugin;
  takenNames: string[];
  redirectUri: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const choices = installs.filter((item) => item.plugin.id === plugin.id);
  const [choice, setChoice] = useState(choices[0]?.name ?? "");
  const [pending, startTransition] = useTransition();
  const selected = choices.find((item) => item.name === choice) ?? choices[0];

  if (!selected) return null;
  const fieldNames = selected.fields.map((field) => field.name);

  function test(form: HTMLFormElement | null) {
    if (!form || !selected) return;
    const values = valuesOf(form, fieldNames);
    startTransition(async () => {
      try {
        const result = await testPlugin({
          data: { projectId, plugin: plugin.id, type: selected.name, values },
        });
        if (result.ok) notifySuccess(`${plugin.name} works`, result.message);
        else notifyError(`${plugin.name} failed the test`, new Error(result.message));
      } catch (error) {
        notifyError("Couldn’t test the plugin", error);
      }
    });
  }

  function install(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) {
      notifyError("The plugin needs a name", new Error("Name it, then add it again."));
      return;
    }
    const values = valuesOf(form, fieldNames);
    if (selected.oauth) {
      startTransition(async () => {
        try {
          const { url } = await startPluginOAuth({
            data: {
              projectId,
              plugin: plugin.id,
              type: selected.name,
              name,
              values,
              customScopes: customScopesOf(form),
            },
          });
          window.location.assign(url);
        } catch (error) {
          notifyError(`Couldn’t connect ${plugin.name}`, error);
        }
      });
      return;
    }
    startTransition(async () => {
      try {
        await createPlugin({
          data: { projectId, plugin: plugin.id, type: selected.name, name, values },
        });
        onOpenChange(false);
        await router.invalidate();
        notifySuccess(
          `Added ${name}`,
          `${plugin.name} nodes are now available in this project’s workflows.`,
        );
      } catch (error) {
        notifyError(`Couldn’t add ${plugin.name}`, error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={install} className="grid gap-4" noValidate>
          <DialogHeader>
            <PluginLogo plugin={plugin} className="mb-1 size-10 rounded-[10px]" />
            <DialogTitle>Add {plugin.name}</DialogTitle>
            <DialogDescription>{selected.description ?? plugin.description}</DialogDescription>
          </DialogHeader>
          {choices.length > 1 ? (
            <Tabs value={selected.name} onValueChange={(value) => setChoice(String(value))}>
              <TabsList className="w-full">
                {choices.map((item) => (
                  <TabsTrigger key={item.name} value={item.name} className="grow">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
          <FieldGroup key={selected.name}>
            {selected.oauth ? (
              <RedirectUriField redirectUri={redirectUri} apiName={selected.oauth.apiName} />
            ) : null}
            <Field>
              <FieldLabel htmlFor="plugin-name">Name</FieldLabel>
              <Input
                id="plugin-name"
                name="name"
                defaultValue={freeNameOf(selected.label, takenNames)}
                maxLength={80}
                autoComplete="off"
              />
              <FieldDescription>How it appears when you pick it in a node.</FieldDescription>
            </Field>
            {selected.fields.map((field) => (
              <Field key={field.name}>
                <FieldLabel htmlFor={`plugin-${field.name}`}>
                  {field.optional ? `${field.label} (optional)` : field.label}
                </FieldLabel>
                <Input
                  id={`plugin-${field.name}`}
                  name={`value-${field.name}`}
                  type={field.kind === "secret" ? "password" : "text"}
                  placeholder={field.placeholder}
                  maxLength={8192}
                  autoComplete="off"
                  spellCheck={false}
                  className={field.kind === "secret" ? undefined : "font-mono"}
                />
                {field.help ? <FieldDescription>{field.help}</FieldDescription> : null}
              </Field>
            ))}
            {selected.oauth ? (
              <ScopeFields
                idPrefix="plugin"
                defaultScopes={selected.oauth.defaultScopes}
                initialScopes={null}
              />
            ) : null}
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            {selected.test && !selected.oauth ? (
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={(event) => test(event.currentTarget.form)}
              >
                Test
              </Button>
            ) : null}
            <Button type="submit" disabled={pending}>
              {selected.oauth ? "Connect with Google" : "Add plugin"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
