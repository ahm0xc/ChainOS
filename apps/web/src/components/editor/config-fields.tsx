import type { JsonValue } from "@repo/engine/graph";
import type { FieldSpec, Pair } from "@repo/engine/plugins";
import { AddIcon } from "@solar-icons/react/outline/add";
import { CloseIcon } from "@solar-icons/react/outline/close";
import type { KeyboardEvent } from "react";

import { Button } from "~/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "~/components/ui/combobox";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";

import { shortId } from "./graph-model";

type Option = { value: string; label: string };

export type InstalledPluginOption = { id: string; name: string; plugin: string; type: string };
type Case = { id: string; value: string };

const monoText = "font-mono text-[12.5px]/5 md:text-[12.5px]/5";

function textOf(value: JsonValue | undefined) {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : String(value);
}

function pairsOf(value: JsonValue | undefined): Pair[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? [{ key: textOf(item.key), value: textOf(item.value) }]
      : [],
  );
}

function casesOf(value: JsonValue | undefined): Case[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? [{ id: textOf(item.id) || shortId(6), value: textOf(item.value) }]
      : [],
  );
}

export function isFieldVisible(spec: FieldSpec, config: Record<string, JsonValue>) {
  if (!spec.showWhen) return true;
  return spec.showWhen.equals.includes(textOf(config[spec.showWhen.field]));
}

function indentOnTab(event: KeyboardEvent<HTMLTextAreaElement>, onChange: (value: string) => void) {
  if (event.key !== "Tab" || event.shiftKey) return;
  event.preventDefault();
  const area = event.currentTarget;
  const start = area.selectionStart;
  const next = `${area.value.slice(0, start)}  ${area.value.slice(area.selectionEnd)}`;
  onChange(next);
  requestAnimationFrame(() => area.setSelectionRange(start + 2, start + 2));
}

export function OptionSelect({
  id,
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  id?: string;
  value: string;
  options: Option[];
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={options}
      value={options.some((option) => option.value === value) ? value : null}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function PairsField({
  pairs,
  keyPlaceholder,
  valuePlaceholder,
  label,
  disabled,
  onChange,
}: {
  pairs: Pair[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  label: string;
  disabled: boolean;
  onChange: (pairs: Pair[]) => void;
}) {
  function update(index: number, patch: Partial<Pair>) {
    onChange(pairs.map((pair, at) => (at === index ? { ...pair, ...patch } : pair)));
  }

  return (
    <div className="flex flex-col gap-1.5">
      {pairs.map((pair, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <Input
            aria-label={`${label} name ${index + 1}`}
            value={pair.key}
            placeholder={keyPlaceholder}
            disabled={disabled}
            spellCheck={false}
            className={`w-2/5 ${monoText}`}
            onChange={(event) => update(index, { key: event.target.value })}
          />
          <Input
            aria-label={`${label} value ${index + 1}`}
            value={pair.value}
            placeholder={valuePlaceholder}
            disabled={disabled}
            spellCheck={false}
            className={monoText}
            onChange={(event) => update(index, { value: event.target.value })}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
            disabled={disabled}
            onClick={() => onChange(pairs.filter((_, at) => at !== index))}
          >
            <CloseIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled}
        onClick={() => onChange([...pairs, { key: "", value: "" }])}
      >
        <AddIcon data-icon="inline-start" />
        Add
      </Button>
    </div>
  );
}

function CasesField({
  cases,
  disabled,
  onChange,
}: {
  cases: Case[];
  disabled: boolean;
  onChange: (cases: Case[]) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {cases.map((item, index) => (
        <div key={item.id} className="flex items-center gap-1.5">
          <Input
            aria-label={`Case ${index + 1}`}
            value={item.value}
            placeholder="order.created"
            disabled={disabled}
            spellCheck={false}
            className={monoText}
            onChange={(event) =>
              onChange(
                cases.map((current) =>
                  current.id === item.id ? { ...current, value: event.target.value } : current,
                ),
              )
            }
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove case ${index + 1}`}
            disabled={disabled}
            onClick={() => onChange(cases.filter((current) => current.id !== item.id))}
          >
            <CloseIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || cases.length >= 20}
        onClick={() => onChange([...cases, { id: shortId(6), value: "" }])}
      >
        <AddIcon data-icon="inline-start" />
        Add case
      </Button>
    </div>
  );
}

function timeZoneNames() {
  const names = Intl.supportedValuesOf("timeZone");
  return names.includes("UTC") ? names : ["UTC", ...names];
}

function TimeZoneField({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Combobox
      items={timeZoneNames()}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <ComboboxInput id={id} placeholder="Find a time zone" className="w-full" />
      <ComboboxContent>
        <ComboboxEmpty>No time zone found.</ComboboxEmpty>
        <ComboboxList>
          {(name: string) => (
            <ComboboxItem key={name} value={name}>
              {name}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export function ConfigField({
  spec,
  nodeId,
  config,
  workflows,
  installedPlugins,
  disabled,
  onChange,
}: {
  spec: FieldSpec;
  nodeId: string;
  config: Record<string, JsonValue>;
  workflows: { id: string; name: string }[];
  installedPlugins: InstalledPluginOption[];
  disabled: boolean;
  onChange: (name: string, value: JsonValue) => void;
}) {
  const id = `${nodeId}-${spec.name}`;
  const value = config[spec.name];
  const set = (next: JsonValue) => onChange(spec.name, next);
  let control;
  let help = spec.help;

  if (spec.kind === "text") {
    control = (
      <Input
        id={id}
        value={textOf(value)}
        placeholder={spec.placeholder}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        className={monoText}
        onChange={(event) => set(event.target.value)}
      />
    );
  } else if (spec.kind === "textarea" || spec.kind === "code") {
    control = (
      <Textarea
        id={id}
        value={textOf(value)}
        placeholder={spec.placeholder}
        disabled={disabled}
        spellCheck={false}
        rows={spec.kind === "textarea" ? (spec.rows ?? 4) : 10}
        className={`${monoText} ${spec.kind === "code" ? "min-h-48 whitespace-pre" : "min-h-20"} max-h-[420px] overflow-auto`}
        onChange={(event) => set(event.target.value)}
        onKeyDown={(event) => indentOnTab(event, set)}
      />
    );
  } else if (spec.kind === "select") {
    control = (
      <OptionSelect
        id={id}
        value={textOf(value)}
        options={spec.options}
        disabled={disabled}
        onChange={set}
      />
    );
  } else if (spec.kind === "pairs") {
    control = (
      <PairsField
        pairs={pairsOf(value)}
        label={spec.label}
        keyPlaceholder={spec.keyPlaceholder}
        valuePlaceholder={spec.valuePlaceholder}
        disabled={disabled}
        onChange={set}
      />
    );
  } else if (spec.kind === "cases") {
    control = <CasesField cases={casesOf(value)} disabled={disabled} onChange={set} />;
  } else if (spec.kind === "timezone") {
    control = <TimeZoneField id={id} value={textOf(value)} disabled={disabled} onChange={set} />;
  } else if (spec.kind === "plugin") {
    const matching = installedPlugins.filter(
      (item) => item.plugin === spec.plugin && item.type === spec.install,
    );
    const current = textOf(value);
    if (matching.length === 0) {
      help = `Add a ${spec.label} plugin on the project’s Plugins page first.`;
    } else if (current && !matching.some((item) => item.id === current)) {
      help = "The plugin this node used was deleted. Choose another one.";
    }
    control = (
      <OptionSelect
        id={id}
        value={current}
        placeholder={matching.length > 0 ? "Choose a plugin" : "No plugins yet"}
        options={matching.map((item) => ({ value: item.id, label: item.name }))}
        disabled={disabled || matching.length === 0}
        onChange={set}
      />
    );
  } else {
    control = (
      <OptionSelect
        id={id}
        value={textOf(value)}
        placeholder={workflows.length > 0 ? "Choose a workflow" : "No other workflows yet"}
        options={workflows.map((item) => ({ value: item.id, label: item.name }))}
        disabled={disabled || workflows.length === 0}
        onChange={set}
      />
    );
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{spec.label}</FieldLabel>
      {control}
      {help ? <FieldDescription>{help}</FieldDescription> : null}
    </Field>
  );
}
