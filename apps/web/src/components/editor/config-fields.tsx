import type { JsonValue } from "@repo/engine/graph";
import { formFieldTypes, httpCredentialsPluginId, maxMergeInputs } from "@repo/engine/plugins";
import type { FieldSpec, Pair, RowColumn } from "@repo/engine/plugins";
import { installOf } from "@repo/engine/registry";
import { AddIcon } from "@solar-icons/react/outline/add";
import { CloseIcon } from "@solar-icons/react/outline/close";
import type { KeyboardEvent } from "react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "~/components/ui/combobox";
import { Field, FieldDescription, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { OptionSelect } from "~/components/ui/option-select";
import { Textarea } from "~/components/ui/textarea";
import type { ScopeSource } from "~/lib/expressions/scope";
import { randomToken } from "~/lib/id";

import { ConditionsField, RulesField } from "./condition-fields";
import { ExpressionField } from "./expression-field";

export type InstalledPluginOption = { id: string; name: string; plugin: string; type: string };
type Case = { id: string; value: string };
type InputItem = { id: string; name: string; value: string; matchOn: string };
type Row = Record<string, string>;
type FormFieldItem = {
  id: string;
  label: string;
  name: string;
  type: string;
  required: boolean;
  placeholder: string;
  options: string[];
};

const formFieldTypeLabels: Record<(typeof formFieldTypes)[number], string> = {
  text: "Text",
  email: "Email",
  number: "Number",
  textarea: "Long text",
  select: "Dropdown",
  checkbox: "Checkbox",
};

const formFieldTypeOptions = formFieldTypes.map((type) => ({
  value: type,
  label: formFieldTypeLabels[type],
}));

const formFieldNamePattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const firstArrived = "first-arrived";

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
      ? [{ id: textOf(item.id) || randomToken(6), value: textOf(item.value) }]
      : [],
  );
}

function inputItemsOf(value: JsonValue | undefined): InputItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? [
          {
            id: textOf(item.id) || randomToken(6),
            name: textOf(item.name),
            value: textOf(item.value),
            matchOn: textOf(item.matchOn),
          },
        ]
      : [],
  );
}

function rowsOf(value: JsonValue | undefined, columns: RowColumn[]): Row[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? [Object.fromEntries(columns.map((column) => [column.name, textOf(item[column.name])]))]
      : [],
  );
}

function inputNameIssueOf(index: number, inputs: InputItem[]) {
  const name = inputs[index]!.name;
  if (!name.trim()) return "Enter a name.";
  if (name === "__proto__" || name === "constructor") return "This name is reserved.";
  if (!formFieldNamePattern.test(name) || name.length > 64) {
    return "Use letters, numbers and underscores, starting with a letter.";
  }
  if (inputs.some((other, at) => at !== index && other.name === name)) {
    return "Another input uses this name.";
  }
  return null;
}

function nextInputName(inputs: InputItem[]) {
  const taken = new Set(inputs.map((input) => input.name));
  let index = inputs.length + 1;
  while (taken.has(`input_${index}`)) index++;
  return `input_${index}`;
}

function emptyRowOf(columns: RowColumn[]): Row {
  return Object.fromEntries(
    columns.map((column) => [
      column.name,
      column.kind === "select" ? (column.options[0]?.value ?? "") : "",
    ]),
  );
}

function formFieldsOf(value: JsonValue | undefined): FormFieldItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    return [
      {
        id: textOf(item.id) || randomToken(6),
        label: textOf(item.label),
        name: textOf(item.name),
        type: formFieldTypes.includes(textOf(item.type) as (typeof formFieldTypes)[number])
          ? textOf(item.type)
          : "text",
        required: item.required === true,
        placeholder: textOf(item.placeholder),
        options: Array.isArray(item.options)
          ? item.options.flatMap((option) => (typeof option === "string" ? [option] : []))
          : [],
      },
    ];
  });
}

function nameIssueOf(index: number, fields: FormFieldItem[]) {
  const raw = fields[index]!.name;
  const name = raw.trim();
  if (!name) return "Enter a name.";
  if (raw !== name) return "Remove the spaces around this name.";
  if (name === "__proto__" || name === "constructor") return "This name is reserved.";
  if (!formFieldNamePattern.test(name) || name.length > 64) {
    return "Use letters, numbers and underscores, starting with a letter.";
  }
  if (fields.some((other, at) => at !== index && other.name.trim() === name)) {
    return "Another field uses this name.";
  }
  return null;
}

function parseOptions(text: string) {
  return text
    .split(",")
    .map((option) => option.trim())
    .filter((option) => option !== "");
}

function OptionsInput({
  ariaLabel,
  options,
  disabled,
  onChange,
}: {
  ariaLabel: string;
  options: string[];
  disabled: boolean;
  onChange: (options: string[]) => void;
}) {
  const [draft, setDraft] = useState(() => options.join(", "));
  const parsed = parseOptions(draft);
  const inSync =
    parsed.length === options.length && parsed.every((option, at) => option === options[at]);
  return (
    <Input
      aria-label={ariaLabel}
      value={inSync ? draft : options.join(", ")}
      placeholder="Option one, option two"
      disabled={disabled}
      spellCheck={false}
      className={monoText}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(parseOptions(event.target.value));
      }}
    />
  );
}

function FormFieldsField({
  fields,
  disabled,
  onChange,
}: {
  fields: FormFieldItem[];
  disabled: boolean;
  onChange: (fields: FormFieldItem[]) => void;
}) {
  function update(id: string, patch: Partial<FormFieldItem>) {
    onChange(fields.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  }

  return (
    <div className="flex flex-col gap-2">
      {fields.map((field, index) => {
        const issue = nameIssueOf(index, fields);
        const showPlaceholder = ["text", "email", "number", "textarea"].includes(field.type);
        return (
          <div
            key={field.id}
            className="border-edge-row flex flex-col gap-2 rounded-[7px] border-[0.5px] p-2.5"
          >
            <div className="flex items-center gap-1.5">
              <Input
                aria-label={`Field ${index + 1} label`}
                value={field.label}
                placeholder="Label"
                disabled={disabled}
                className="w-2/5"
                onChange={(event) => update(field.id, { label: event.target.value })}
              />
              <Input
                aria-label={`Field ${index + 1} name`}
                value={field.name}
                placeholder="name"
                disabled={disabled}
                spellCheck={false}
                className={`${monoText} w-2/5`}
                aria-invalid={issue ? true : undefined}
                onChange={(event) => update(field.id, { name: event.target.value })}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove field ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(fields.filter((item) => item.id !== field.id))}
              >
                <CloseIcon />
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <OptionSelect
                ariaLabel={`Field ${index + 1} type`}
                value={field.type}
                options={formFieldTypeOptions}
                disabled={disabled}
                onChange={(type) => update(field.id, { type })}
              />
              <Checkbox
                id={`field-${field.id}-required`}
                checked={field.required}
                disabled={disabled}
                onCheckedChange={(checked) => update(field.id, { required: checked === true })}
              />
              <Label
                htmlFor={`field-${field.id}-required`}
                className="text-fg-secondary font-normal"
              >
                Required
              </Label>
            </div>
            {showPlaceholder ? (
              <Input
                aria-label={`Field ${index + 1} placeholder`}
                value={field.placeholder}
                placeholder="Placeholder"
                disabled={disabled}
                onChange={(event) => update(field.id, { placeholder: event.target.value })}
              />
            ) : null}
            {field.type === "select" ? (
              <OptionsInput
                ariaLabel={`Field ${index + 1} options`}
                options={field.options}
                disabled={disabled}
                onChange={(options) => update(field.id, { options })}
              />
            ) : null}
            {issue ? <FieldError>{issue}</FieldError> : null}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || fields.length >= 20}
        onClick={() =>
          onChange([
            ...fields,
            {
              id: randomToken(6),
              label: "",
              name: `field_${fields.length + 1}`,
              type: "text",
              required: false,
              placeholder: "",
              options: [],
            },
          ])
        }
      >
        <AddIcon data-icon="inline-start" />
        Add field
      </Button>
    </div>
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

function PairsField({
  pairs,
  keyPlaceholder,
  valuePlaceholder,
  label,
  disabled,
  scope,
  onChange,
}: {
  pairs: Pair[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  label: string;
  disabled: boolean;
  scope: ScopeSource | null;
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
            className={`w-2/5 shrink-0 ${monoText}`}
            onChange={(event) => update(index, { key: event.target.value })}
          />
          {scope ? (
            <ExpressionField
              ariaLabel={`${label} value ${index + 1}`}
              value={pair.value}
              placeholder={valuePlaceholder}
              disabled={disabled}
              scope={scope}
              className="min-w-0 flex-1"
              onChange={(value) => update(index, { value })}
            />
          ) : (
            <Input
              aria-label={`${label} value ${index + 1}`}
              value={pair.value}
              placeholder={valuePlaceholder}
              disabled={disabled}
              spellCheck={false}
              className={`min-w-0 flex-1 ${monoText}`}
              onChange={(event) => update(index, { value: event.target.value })}
            />
          )}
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

function RowsField({
  rows,
  columns,
  label,
  addLabel,
  max,
  disabled,
  scope,
  onChange,
}: {
  rows: Row[];
  columns: RowColumn[];
  label: string;
  addLabel: string;
  max: number;
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (rows: Row[]) => void;
}) {
  function update(index: number, name: string, value: string) {
    onChange(rows.map((row, at) => (at === index ? { ...row, [name]: value } : row)));
  }

  function control(row: Row, index: number, column: RowColumn) {
    const ariaLabel = `${label} ${index + 1} ${column.label.toLowerCase()}`;
    const value = row[column.name] ?? "";
    if (column.kind === "select") {
      return (
        <div key={column.name} className="min-w-0 flex-1">
          <OptionSelect
            ariaLabel={ariaLabel}
            value={value}
            options={column.options}
            disabled={disabled}
            onChange={(next) => update(index, column.name, next)}
          />
        </div>
      );
    }
    if (scope && column.expression) {
      return (
        <ExpressionField
          key={column.name}
          ariaLabel={ariaLabel}
          value={value}
          placeholder={column.placeholder}
          disabled={disabled}
          scope={scope}
          className="min-w-0 flex-1"
          onChange={(next) => update(index, column.name, next)}
        />
      );
    }
    return (
      <Input
        key={column.name}
        aria-label={ariaLabel}
        value={value}
        placeholder={column.placeholder}
        disabled={disabled}
        spellCheck={false}
        className={`min-w-0 flex-1 ${monoText}`}
        onChange={(event) => update(index, column.name, event.target.value)}
      />
    );
  }

  const isStacked = columns.length > 2;
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((row, index) => (
        <div
          key={index}
          className={
            isStacked
              ? "border-edge-row flex flex-col gap-1.5 rounded-[7px] border-[0.5px] p-2"
              : "flex flex-col gap-1.5"
          }
        >
          <div className="flex items-center gap-1.5">
            {columns.slice(0, 2).map((column) => control(row, index, column))}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, at) => at !== index))}
            >
              <CloseIcon />
            </Button>
          </div>
          {columns.slice(2).map((column) => (
            <div key={column.name} className="flex">
              {control(row, index, column)}
            </div>
          ))}
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || rows.length >= max}
        onClick={() => onChange([...rows, emptyRowOf(columns)])}
      >
        <AddIcon data-icon="inline-start" />
        {addLabel}
      </Button>
    </div>
  );
}

function CasesField({
  cases,
  disabled,
  scope,
  onChange,
}: {
  cases: Case[];
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (cases: Case[]) => void;
}) {
  function update(id: string, value: string) {
    onChange(cases.map((current) => (current.id === id ? { ...current, value } : current)));
  }

  return (
    <div className="flex flex-col gap-1.5">
      {cases.map((item, index) => (
        <div key={item.id} className="flex items-center gap-1.5">
          {scope ? (
            <ExpressionField
              ariaLabel={`Case ${index + 1}`}
              value={item.value}
              placeholder="order.created"
              disabled={disabled}
              scope={scope}
              onChange={(value) => update(item.id, value)}
            />
          ) : (
            <Input
              aria-label={`Case ${index + 1}`}
              value={item.value}
              placeholder="order.created"
              disabled={disabled}
              spellCheck={false}
              className={monoText}
              onChange={(event) => update(item.id, event.target.value)}
            />
          )}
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
        onClick={() => onChange([...cases, { id: randomToken(6), value: "" }])}
      >
        <AddIcon data-icon="inline-start" />
        Add case
      </Button>
    </div>
  );
}

function InputsField({
  inputs,
  matches,
  disabled,
  scope,
  onChange,
}: {
  inputs: InputItem[];
  matches: boolean;
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (inputs: InputItem[]) => void;
}) {
  function update(id: string, patch: Partial<InputItem>) {
    onChange(inputs.map((input) => (input.id === id ? { ...input, ...patch } : input)));
  }

  return (
    <div className="flex flex-col gap-2">
      {inputs.map((input, index) => {
        const issue = inputNameIssueOf(index, inputs);
        return (
          <div
            key={input.id}
            className="border-edge-row flex flex-col gap-2 rounded-[7px] border-[0.5px] p-2.5"
          >
            <div className="flex items-center gap-1.5">
              <Input
                aria-label={`Input ${index + 1} name`}
                value={input.name}
                placeholder="name"
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                className={`${monoText} min-w-0 flex-1`}
                aria-invalid={issue ? true : undefined}
                onChange={(event) => update(input.id, { name: event.target.value })}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove input ${index + 1}`}
                disabled={disabled || inputs.length <= 2}
                onClick={() => onChange(inputs.filter((item) => item.id !== input.id))}
              >
                <CloseIcon />
              </Button>
            </div>
            {scope ? (
              <ExpressionField
                ariaLabel={`Input ${index + 1} value`}
                value={input.value}
                placeholder="The connected node’s output"
                disabled={disabled}
                scope={scope}
                onChange={(value) => update(input.id, { value })}
              />
            ) : (
              <Input
                aria-label={`Input ${index + 1} value`}
                value={input.value}
                placeholder="The connected node’s output"
                disabled={disabled}
                spellCheck={false}
                className={monoText}
                onChange={(event) => update(input.id, { value: event.target.value })}
              />
            )}
            {matches ? (
              <Input
                aria-label={`Input ${index + 1} match field`}
                value={input.matchOn}
                placeholder="Match field, when it differs"
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                className={monoText}
                onChange={(event) => update(input.id, { matchOn: event.target.value })}
              />
            ) : null}
            {issue ? <FieldError>{issue}</FieldError> : null}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || inputs.length >= maxMergeInputs}
        onClick={() =>
          onChange([
            ...inputs,
            { id: randomToken(6), name: nextInputName(inputs), value: "", matchOn: "" },
          ])
        }
      >
        <AddIcon data-icon="inline-start" />
        Add input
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

const noCredential = "$none";

export function ConfigField({
  spec,
  nodeId,
  config,
  workflows,
  installedPlugins,
  disabled,
  scope,
  help: helpOverride,
  onChange,
  onConnectPlugin,
}: {
  spec: FieldSpec;
  nodeId: string;
  config: Record<string, JsonValue>;
  workflows: { id: string; name: string }[];
  installedPlugins: InstalledPluginOption[];
  disabled: boolean;
  scope: ScopeSource | null;
  help?: string;
  onChange: (name: string, value: JsonValue) => void;
  onConnectPlugin?: (plugin: string, install: string, label: string) => void;
}) {
  const id = `${nodeId}-${spec.name}`;
  const value = config[spec.name];
  const set = (next: JsonValue) => onChange(spec.name, next);
  let control;
  let help = helpOverride ?? spec.help;

  if (scope && (spec.kind === "text" || spec.kind === "textarea" || spec.kind === "code")) {
    const isScript = spec.kind === "code" && spec.language === "javascript";
    control = (
      <ExpressionField
        id={id}
        value={textOf(value)}
        placeholder={spec.placeholder}
        disabled={disabled}
        scope={scope}
        ariaLabel={spec.label}
        variant={spec.kind === "text" ? "line" : spec.kind === "code" ? "code" : "text"}
        language={isScript ? "code" : "template"}
        rows={spec.kind === "textarea" ? (spec.rows ?? 4) : undefined}
        onChange={set}
      />
    );
  } else if (spec.kind === "text") {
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
    const current = textOf(value);
    help = helpOverride ?? spec.options.find((option) => option.value === current)?.help ?? help;
    control = (
      <OptionSelect
        id={id}
        value={current}
        options={spec.options}
        disabled={disabled}
        onChange={set}
      />
    );
  } else if (spec.kind === "inputs") {
    control = (
      <InputsField
        inputs={inputItemsOf(value)}
        matches={textOf(config.mode) === "match"}
        disabled={disabled}
        scope={scope}
        onChange={set}
      />
    );
  } else if (spec.kind === "input") {
    const inputs = inputItemsOf(config[spec.inputs]);
    const current = textOf(value);
    const chosen = inputs.find((input) => input.id === current || input.name === current);
    control = (
      <OptionSelect
        id={id}
        value={chosen?.id ?? firstArrived}
        options={[
          { value: firstArrived, label: spec.emptyLabel },
          ...inputs.map((input) => ({ value: input.id, label: input.name || input.id })),
        ]}
        disabled={disabled}
        onChange={(next) => set(next === firstArrived ? "" : next)}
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
        scope={scope}
        onChange={set}
      />
    );
  } else if (spec.kind === "cases") {
    control = (
      <CasesField cases={casesOf(value)} disabled={disabled} scope={scope} onChange={set} />
    );
  } else if (spec.kind === "rows") {
    control = (
      <RowsField
        rows={rowsOf(value, spec.columns)}
        columns={spec.columns}
        label={spec.label}
        addLabel={spec.addLabel}
        max={spec.max}
        disabled={disabled}
        scope={scope}
        onChange={set}
      />
    );
  } else if (spec.kind === "conditions") {
    control = (
      <ConditionsField
        label="Condition"
        value={value}
        disabled={disabled}
        scope={scope}
        onChange={set}
      />
    );
  } else if (spec.kind === "rules") {
    control = <RulesField value={value} disabled={disabled} scope={scope} onChange={set} />;
  } else if (spec.kind === "formFields") {
    control = <FormFieldsField fields={formFieldsOf(value)} disabled={disabled} onChange={set} />;
  } else if (spec.kind === "timezone") {
    control = <TimeZoneField id={id} value={textOf(value)} disabled={disabled} onChange={set} />;
  } else if (spec.kind === "plugin") {
    const matching = installedPlugins.filter(
      (item) => item.plugin === spec.plugin && item.type === spec.install,
    );
    const current = textOf(value);
    if (matching.length === 0) {
      control = (
        <Button
          id={id}
          type="button"
          variant="secondary"
          disabled={disabled}
          onClick={() => onConnectPlugin?.(spec.plugin, spec.install, spec.label)}
        >
          Connect {spec.label}
        </Button>
      );
    } else {
      if (current && !matching.some((item) => item.id === current)) {
        help = "The plugin this node used was deleted. Choose another one.";
      }
      control = (
        <OptionSelect
          id={id}
          value={current}
          placeholder="Choose a plugin"
          options={matching.map((item) => ({ value: item.id, label: item.name }))}
          disabled={disabled}
          onChange={set}
        />
      );
    }
  } else if (spec.kind === "credential") {
    const usable = installedPlugins.flatMap((item) => {
      const install = installOf(item.plugin, item.type);
      if (!install?.httpAuth) return [];
      const isGeneric = install.plugin.id === httpCredentialsPluginId;
      return [
        { value: item.id, label: isGeneric ? item.name : `${item.name} (${install.plugin.name})` },
      ];
    });
    const current = textOf(value);
    if (current && !usable.some((item) => item.value === current)) {
      help = "The credential this node used is not in this project. Choose another one or None.";
    }
    control = (
      <div className="flex items-center gap-2">
        <div className="min-w-0 grow">
          <OptionSelect
            id={id}
            value={current || noCredential}
            placeholder="Choose a credential"
            options={[{ value: noCredential, label: "None" }, ...usable]}
            disabled={disabled}
            onChange={(next) => set(next === noCredential ? "" : next)}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={disabled}
          onClick={() => onConnectPlugin?.(httpCredentialsPluginId, "bearer", spec.label)}
        >
          New
        </Button>
      </div>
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
