import { CheckCircleIcon } from "@solar-icons/react/bold/check-circle";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { notifyError } from "~/components/app/notify";
import { PluginLogo } from "~/components/app/plugin-logo";
import { SetupGuideDisclosure } from "~/components/app/setup-guide";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { PasswordInput } from "~/components/ui/password-input";
import { discardPreloads } from "~/lib/router/preload";
import { setSecrets } from "~/lib/secrets/functions";
import { installOfSecret } from "~/lib/workflows/setup-tasks";
import type { ExampleValue, MissingConnection, SetupTasks } from "~/lib/workflows/setup-tasks";

export type SetupPanelActions = {
  onConnect: (plugin: string, install: string) => void;
  onUsePlugin: (plugin: string, install: string, installId: string) => void;
  onSecretSaved: (name: string) => void;
  onFillExample: (example: ExampleValue, value: string) => void;
  onKeepExample: (example: ExampleValue) => void;
  onOpenNode: (nodeId: string) => void;
  onClose: () => void;
};

function placesLabel(keys: string[]) {
  const unique = [...new Set(keys)];
  const shown = unique.slice(0, 3).join(", ");
  return unique.length > 3 ? `${shown} and ${unique.length - 3} more` : shown;
}

function SetupSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">{title}</h3>
        <p className="text-fg-tertiary text-[12.5px]/[18px]">{description}</p>
      </div>
      <ul className="flex flex-col gap-4">{children}</ul>
    </section>
  );
}

function ConnectionTask({
  connection,
  onConnect,
  onUsePlugin,
}: {
  connection: MissingConnection;
  onConnect: () => void;
  onUsePlugin: (installId: string) => void;
}) {
  const { install, nodes, options } = connection;
  const selectId = `setup-${connection.id}`;
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <PluginLogo plugin={install.plugin} />
        <div className="flex min-w-0 grow flex-col">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {install.label}
          </span>
          <span className="text-fg-tertiary truncate text-[12.5px]/[18px]">
            Used by {placesLabel(nodes.map((node) => node.key))}
          </span>
        </div>
        <Button variant="secondary" size="sm" onClick={onConnect}>
          {options.length > 0 ? "Connect another" : "Connect"}
        </Button>
      </div>
      {options.length > 0 ? (
        <Field>
          <FieldLabel htmlFor={selectId}>Use one you already connected</FieldLabel>
          <OptionSelect
            id={selectId}
            value=""
            placeholder="Choose a plugin"
            options={options.map((item) => ({ value: item.id, label: item.name }))}
            disabled={false}
            onChange={onUsePlugin}
          />
        </Field>
      ) : null}
    </li>
  );
}

function SecretTask({
  name,
  projectId,
  onSaved,
}: {
  name: string;
  projectId: string;
  onSaved: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const install = installOfSecret(name);
  const inputId = `setup-secret-${name}`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
    if (!value) return;
    setSaving(true);
    try {
      await setSecrets({ data: { projectId, secrets: [{ name, value }] } });
      discardPreloads(router);
      onSaved();
    } catch (error) {
      notifyError("Couldn’t save the secret", error);
      setSaving(false);
    }
  }

  return (
    <li className="flex flex-col gap-2">
      <form onSubmit={(event) => void save(event)}>
        <Field>
          <FieldLabel htmlFor={inputId} className="font-mono">
            {name}
          </FieldLabel>
          <div className="flex items-center gap-2">
            <PasswordInput
              id={inputId}
              name="value"
              required
              maxLength={8192}
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" variant="secondary" disabled={saving}>
              Save
            </Button>
          </div>
        </Field>
      </form>
      {install ? <SetupGuideDisclosure install={install} nodes={[]} /> : null}
    </li>
  );
}

function ExampleTask({
  example,
  onFill,
  onKeep,
  onOpenNode,
}: {
  example: ExampleValue;
  onFill: (value: string) => void;
  onKeep: () => void;
  onOpenNode: (nodeId: string) => void;
}) {
  const inputId = `setup-example-${example.id}`;
  const usedBy = `Used by ${placesLabel(example.places.map((place) => place.nodeKey))}`;
  const [firstPlace] = example.places;

  if (example.token === null) {
    return (
      <li className="flex items-center gap-2">
        <div className="flex min-w-0 grow flex-col">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {example.label}
          </span>
          <span className="text-fg-tertiary truncate text-[12.5px]/[18px]">{usedBy}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={onKeep}>
          Keep as is
        </Button>
        {firstPlace ? (
          <Button variant="secondary" size="sm" onClick={() => onOpenNode(firstPlace.nodeId)}>
            Open node
          </Button>
        ) : null}
      </li>
    );
  }

  function fill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("value") ?? "").trim();
    if (value) onFill(value);
  }

  return (
    <li>
      <form onSubmit={fill}>
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={inputId}>{example.label}</FieldLabel>
            <Button type="button" variant="ghost" size="xs" onClick={onKeep}>
              Keep as is
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Input
              id={inputId}
              name="value"
              required
              placeholder={example.token}
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" variant="secondary">
              Fill in
            </Button>
          </div>
          <FieldDescription>
            {example.help ? `${example.help} ` : null}
            {usedBy}.
          </FieldDescription>
        </Field>
      </form>
    </li>
  );
}

export function SetupPanel({
  tasks,
  projectId,
  actions,
}: {
  tasks: SetupTasks;
  projectId: string;
  actions: SetupPanelActions;
}) {
  const { connections, secrets, examples, count } = tasks;
  return (
    <aside aria-label="Set up" className="bg-surface-main flex h-full min-w-0 flex-col">
      <header className="flex shrink-0 items-center gap-2 px-4 pt-3.5 pb-3">
        <div className="flex min-w-0 grow flex-col">
          <h2 className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            Set up this workflow
          </h2>
          <p className="text-fg-tertiary truncate text-[12.5px]/[18px] tracking-[-0.005em]">
            {count === 0
              ? "Nothing left to do"
              : count === 1
                ? "1 thing left"
                : `${count} things left`}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the panel"
          onClick={actions.onClose}
        >
          <CloseIcon />
        </Button>
      </header>
      {count === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CheckCircleIcon />
            </EmptyMedia>
            <EmptyTitle>Ready to test</EmptyTitle>
            <EmptyDescription>
              Run the workflow to check it. When it does what you want, publish it and turn it on.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex min-h-0 grow flex-col gap-7 overflow-y-auto px-4 pt-1 pb-6">
          {connections.length > 0 ? (
            <SetupSection
              title="Connect your accounts"
              description="Each one opens with a guide to the exact access it needs."
            >
              {connections.map((connection) => {
                const { install } = connection;
                return (
                  <ConnectionTask
                    key={connection.id}
                    connection={connection}
                    onConnect={() => actions.onConnect(install.plugin.id, install.name)}
                    onUsePlugin={(id) => actions.onUsePlugin(install.plugin.id, install.name, id)}
                  />
                );
              })}
            </SetupSection>
          ) : null}
          {secrets.length > 0 ? (
            <SetupSection
              title="Add secrets"
              description="Saved encrypted in this project, never in the workflow."
            >
              {secrets.map((name) => (
                <SecretTask
                  key={name}
                  name={name}
                  projectId={projectId}
                  onSaved={() => actions.onSecretSaved(name)}
                />
              ))}
            </SetupSection>
          ) : null}
          {examples.length > 0 ? (
            <SetupSection
              title="Replace example values"
              description="Filling one in changes it in every node that uses it."
            >
              {examples.map((example) => (
                <ExampleTask
                  key={example.id}
                  example={example}
                  onFill={(value) => actions.onFillExample(example, value)}
                  onKeep={() => actions.onKeepExample(example)}
                  onOpenNode={actions.onOpenNode}
                />
              ))}
            </SetupSection>
          ) : null}
        </div>
      )}
    </aside>
  );
}
