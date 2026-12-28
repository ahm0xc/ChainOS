import { installOf } from "@repo/engine/registry";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState, useTransition } from "react";
import type { FormEvent, ReactElement } from "react";

import { notifyError, notifySuccess } from "~/components/app/notify";
import { PluginFieldInput, valuesOf } from "~/components/app/plugin-field-input";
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
  DialogTrigger,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { getPluginSettings, testPlugin, updatePlugin } from "~/lib/plugins/functions";

type PluginSettings = Awaited<ReturnType<typeof getPluginSettings>>;

export function EditPluginDialog({
  installed,
  trigger,
}: {
  installed: { id: string; name: string; plugin: string; type: string };
  trigger: ReactElement;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<PluginSettings | null>(null);
  const [pending, startTransition] = useTransition();
  const definition = installOf(installed.plugin, installed.type);

  useEffect(() => {
    if (!open) return;
    let ignored = false;
    getPluginSettings({ data: { installedPluginId: installed.id } })
      .then((loaded) => {
        if (!ignored) setSettings(loaded);
      })
      .catch((error) => {
        if (ignored) return;
        notifyError(`Couldn’t load ${installed.name}`, error);
        setOpen(false);
      });
    return () => {
      ignored = true;
      setSettings(null);
    };
  }, [open, installed.id, installed.name]);

  if (!definition) return null;
  const fieldNames = definition.fields.map((field) => field.name);
  const idPrefix = `edit-${installed.id}`;

  function test(form: HTMLFormElement | null) {
    if (!form) return;
    const values = valuesOf(form, fieldNames);
    startTransition(async () => {
      try {
        const result = await testPlugin({ data: { installedPluginId: installed.id, values } });
        if (result.ok) notifySuccess(`${installed.name} works`, result.message);
        else notifyError(`${installed.name} failed the test`, new Error(result.message));
      } catch (error) {
        notifyError("Couldn’t test the plugin", error);
      }
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) {
      notifyError("The plugin needs a name", new Error("Name it, then save again."));
      return;
    }
    const values = valuesOf(form, fieldNames);
    startTransition(async () => {
      try {
        await updatePlugin({ data: { installedPluginId: installed.id, name, values } });
        setOpen(false);
        await router.invalidate();
        notifySuccess(`Saved ${name}`, "Workflows use the new values from their next run.");
      } catch (error) {
        notifyError(`Couldn’t save ${installed.name}`, error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={save} className="grid gap-4" noValidate>
          <DialogHeader>
            <PluginLogo plugin={definition.plugin} className="mb-1 size-10 rounded-[10px]" />
            <DialogTitle>Edit {installed.name}</DialogTitle>
            <DialogDescription>
              Nodes keep using this plugin with the name and values you save here.
            </DialogDescription>
          </DialogHeader>
          {settings ? (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-name`}>Name</FieldLabel>
                <Input
                  id={`${idPrefix}-name`}
                  name="name"
                  defaultValue={installed.name}
                  maxLength={80}
                  autoComplete="off"
                />
                <FieldDescription>How it appears when you pick it in a node.</FieldDescription>
              </Field>
              {definition.fields.map((field) => {
                const isSaved = settings.savedSecrets.includes(field.name);
                return (
                  <Field key={field.name}>
                    <FieldLabel htmlFor={`${idPrefix}-${field.name}`}>
                      {field.optional ? `${field.label} (optional)` : field.label}
                    </FieldLabel>
                    <PluginFieldInput
                      field={field}
                      idPrefix={idPrefix}
                      defaultValue={settings.values[field.name]}
                      placeholder={isSaved ? "Saved. Leave blank to keep it" : field.placeholder}
                    />
                    {field.help ? <FieldDescription>{field.help}</FieldDescription> : null}
                  </Field>
                );
              })}
            </FieldGroup>
          ) : (
            <div className="grid gap-4">
              {["name", ...fieldNames].map((name) => (
                <Skeleton key={name} className="h-8 w-full" />
              ))}
            </div>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            {definition.test ? (
              <Button
                type="button"
                variant="secondary"
                disabled={pending || !settings}
                onClick={(event) => test(event.currentTarget.form)}
              >
                Test
              </Button>
            ) : null}
            <Button type="submit" disabled={pending || !settings}>
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
