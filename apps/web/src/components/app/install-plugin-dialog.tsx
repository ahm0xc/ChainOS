import { installOf, installs, nodeDefinitions } from "@repo/engine/registry";
import type { RegisteredPlugin } from "@repo/engine/registry";
import type { SetupNode } from "@repo/engine/setup";
import { ImportIcon } from "@solar-icons/react/outline/import";
import { useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";
import type { FormEvent } from "react";

import { notifyError, notifySuccess } from "~/components/app/notify";
import {
  RedirectUriField,
  ScopeFields,
  customScopesOf,
} from "~/components/app/oauth-connect-fields";
import { PluginFieldInput, valuesOf } from "~/components/app/plugin-field-input";
import { PluginGlyph, PluginLogo } from "~/components/app/plugin-logo";
import { SetupGuideDisclosure } from "~/components/app/setup-guide";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { TrayPanel, TrayRow } from "~/components/ui/tray";
import { createPlugin, startPluginOAuth, testPlugin } from "~/lib/plugins/functions";
import { oauthProviderOf } from "~/lib/plugins/oauth-provider";

const credentialFieldNames = ["clientId", "clientSecret"];

const clientSourceOptions = [
  { value: "managed", label: "Quick connect" },
  { value: "custom", label: "Custom" },
];

type ImportSource = { id: string; name: string; account: string | null; managed: boolean };

function freeNameOf(label: string, takenNames: string[]) {
  if (!takenNames.includes(label)) return label;
  let count = 2;
  while (takenNames.includes(`${label} ${count}`)) count++;
  return `${label} ${count}`;
}

export type InstalledPluginResult = {
  id: string;
  plugin: string;
  type: string;
  name: string;
};

export function InstallPluginDialog({
  projectId,
  plugin,
  installedPlugins,
  takenNames,
  redirectUri,
  managedClients,
  open,
  onOpenChange,
  initialType,
  onInstalled,
  returnTo,
  nodes,
}: {
  projectId: string;
  plugin: RegisteredPlugin;
  installedPlugins: (ImportSource & { plugin: string; type: string })[];
  takenNames: string[];
  redirectUri: string;
  managedClients: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialType?: string;
  onInstalled?: (installed: InstalledPluginResult) => void;
  returnTo?: string;
  nodes?: SetupNode[];
}) {
  const router = useRouter();
  const choices = installs.filter((item) => item.plugin.id === plugin.id);
  const [choice, setChoice] = useState(
    () => choices.find((item) => item.name === initialType)?.name ?? choices[0]?.name ?? "",
  );
  const [importSourceId, setImportSourceId] = useState<string | null>(null);
  const [clientSource, setClientSource] = useState<"managed" | "custom">("managed");
  const [pending, startTransition] = useTransition();
  const selected = choices.find((item) => item.name === choice) ?? choices[0];

  if (!selected) return null;
  const fieldNames = selected.fields.map((field) => field.name);
  const canUseManaged = managedClients.includes(selected.oauth?.managedClient ?? "");
  const managed = canUseManaged && clientSource === "managed";
  const importSources = selected.oauth
    ? installedPlugins.filter((item) => {
        const oauth = installOf(item.plugin, item.type)?.oauth;
        return (
          !item.managed &&
          typeof oauth?.authorizeUrl === "string" &&
          oauth.authorizeUrl === selected.oauth?.authorizeUrl &&
          oauth?.tokenUrl === selected.oauth?.tokenUrl
        );
      })
    : [];
  const canImport =
    !managed &&
    importSources.length > 0 &&
    credentialFieldNames.every((name) => fieldNames.includes(name));
  const importSource = canImport
    ? importSources.find((item) => item.id === importSourceId)
    : undefined;

  function changeOpen(next: boolean) {
    if (!next) setImportSourceId(null);
    onOpenChange(next);
  }

  function changeChoice(value: string) {
    setChoice(value);
    setImportSourceId(null);
  }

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
    const values = valuesOf(
      form,
      importSource || managed
        ? fieldNames.filter((fieldName) => !credentialFieldNames.includes(fieldName))
        : fieldNames,
    );
    if (selected.oauth) {
      startTransition(async () => {
        try {
          const { url } = await startPluginOAuth({
            data: {
              projectId,
              plugin: plugin.id,
              type: selected.name,
              name,
              ...(importSource ? { importFrom: importSource.id } : {}),
              ...(managed ? { useManagedClient: true } : {}),
              ...(importSource && Object.keys(values).length === 0 ? {} : { values }),
              customScopes: customScopesOf(form),
              ...(returnTo ? { returnTo } : {}),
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
        const created = await createPlugin({
          data: { projectId, plugin: plugin.id, type: selected.name, name, values },
        });
        onOpenChange(false);
        onInstalled?.({ id: created.id, plugin: plugin.id, type: selected.name, name });
        await router.invalidate();
        notifySuccess(
          `Added ${name}`,
          selected.httpAuth && !nodeDefinitions.some((node) => node.plugin.id === plugin.id)
            ? "Pick it under Authentication in any HTTP Request node of this project."
            : `${plugin.name} nodes are now available in this project’s workflows.`,
        );
      } catch (error) {
        notifyError(`Couldn’t add ${plugin.name}`, error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent>
        <form onSubmit={install} className="grid gap-4" noValidate>
          {canUseManaged ? (
            <Select
              items={clientSourceOptions}
              value={clientSource}
              onValueChange={(value) => setClientSource(value === "custom" ? "custom" : "managed")}
            >
              <SelectTrigger
                size="sm"
                aria-label="Sign in through"
                className="absolute top-3.5 right-12"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" alignItemWithTrigger={false}>
                <SelectGroup>
                  {clientSourceOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
          <DialogHeader>
            <PluginLogo plugin={plugin} className="mb-1 size-10 rounded-[10px]" />
            <DialogTitle>Add {plugin.name}</DialogTitle>
            <DialogDescription>{selected.description ?? plugin.description}</DialogDescription>
          </DialogHeader>
          {choices.length > 1 ? (
            <Tabs value={selected.name} onValueChange={(value) => changeChoice(String(value))}>
              <TabsList className="w-full">
                {choices.map((item) => (
                  <TabsTrigger key={item.name} value={item.name} className="grow">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
          {managed ? null : (
            <SetupGuideDisclosure
              key={`guide-${selected.name}`}
              install={selected}
              nodes={nodes}
              defaultOpen={
                !installedPlugins.some(
                  (item) => item.plugin === plugin.id && item.type === selected.name,
                )
              }
            />
          )}
          <FieldGroup key={selected.name}>
            {selected.oauth && !managed ? <RedirectUriField redirectUri={redirectUri} /> : null}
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
            {selected.fields.map((field) => {
              if (managed && credentialFieldNames.includes(field.name)) return null;
              if (importSource && credentialFieldNames.includes(field.name)) {
                if (field.name !== "clientId") return null;
                return (
                  <TrayPanel key="imported-credentials">
                    <TrayRow className="flex-row items-center gap-3 py-2.5">
                      <p className="text-fg-secondary min-w-0 grow text-[13px]/5">
                        Client ID and client secret are imported from{" "}
                        <span className="text-fg-primary font-medium">{importSource.name}</span>
                        {importSource.account ? ` (${importSource.account})` : ""}.
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setImportSourceId(null)}
                      >
                        Stop importing
                      </Button>
                    </TrayRow>
                  </TrayPanel>
                );
              }
              return (
                <Field key={field.name}>
                  {canImport && field.name === "clientId" ? (
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor={`plugin-${field.name}`}>
                        {field.optional ? `${field.label} (optional)` : field.label}
                      </FieldLabel>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={<Button type="button" variant="secondary" size="sm" />}
                        >
                          <ImportIcon />
                          Import from
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                          {importSources.map((source) => (
                            <DropdownMenuItem
                              key={source.id}
                              onClick={() => setImportSourceId(source.id)}
                            >
                              <PluginGlyph
                                plugin={installOf(source.plugin, source.type)?.plugin ?? null}
                                className="size-4"
                              />
                              <span className="truncate">{source.name}</span>
                              {source.account ? (
                                <span className="text-fg-tertiary ml-auto truncate text-[12.5px]/[18px]">
                                  {source.account}
                                </span>
                              ) : null}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ) : (
                    <FieldLabel htmlFor={`plugin-${field.name}`}>
                      {field.optional ? `${field.label} (optional)` : field.label}
                    </FieldLabel>
                  )}
                  <PluginFieldInput field={field} />
                  {field.help ? <FieldDescription>{field.help}</FieldDescription> : null}
                </Field>
              );
            })}
            {selected.oauth && !managed ? (
              <ScopeFields
                idPrefix="plugin"
                defaultScopes={selected.oauth.defaultScopes}
                requiredScopes={selected.oauth.requiredScopes}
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
              {selected.oauth ? `Connect with ${oauthProviderOf(selected.oauth)}` : "Add plugin"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
