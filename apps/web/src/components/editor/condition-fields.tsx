import {
  conditionOperators,
  conditionTypeLabels,
  conditionTypes,
  maxConditions,
} from "@repo/engine/conditions";
import type { ConditionType } from "@repo/engine/conditions";
import type { JsonValue } from "@repo/engine/graph";
import { AddIcon } from "@solar-icons/react/outline/add";
import { CloseIcon } from "@solar-icons/react/outline/close";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import type { ScopeSource } from "~/lib/expressions/scope";
import { randomToken } from "~/lib/id";

import { ExpressionField } from "./expression-field";

type ConditionItem = {
  id: string;
  left: string;
  type: ConditionType;
  operator: string;
  right: string;
};

type RuleItem = { id: string; name: string; combinator: string; conditions: ConditionItem[] };

const maxRules = 20;

const monoText = "font-mono text-[12.5px]/5 md:text-[12.5px]/5";

const typeOptions = conditionTypes.map((type) => ({
  value: type,
  label: conditionTypeLabels[type],
}));

const combinatorOptions = [
  { value: "and", label: "All conditions are true (AND)" },
  { value: "or", label: "Any condition is true (OR)" },
];

const rightPlaceholders: Record<ConditionType, string> = {
  string: "paid",
  number: "100",
  date: "2027-01-31",
  boolean: "true",
  list: "admin",
  object: "",
};

function textOf(value: JsonValue | undefined) {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : String(value);
}

function isRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function typeOf(value: JsonValue | undefined): ConditionType {
  return conditionTypes.find((type) => type === value) ?? "string";
}

function conditionsOf(value: JsonValue | undefined): ConditionItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const type = typeOf(item.type);
    return [
      {
        id: textOf(item.id) || randomToken(6),
        left: textOf(item.left),
        type,
        operator: textOf(item.operator) || conditionOperators[type][0]!.value,
        right: textOf(item.right),
      },
    ];
  });
}

function rulesOf(value: JsonValue | undefined): RuleItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    isRecord(item)
      ? [
          {
            id: textOf(item.id) || randomToken(6),
            name: textOf(item.name),
            combinator: item.combinator === "or" ? "or" : "and",
            conditions: conditionsOf(item.conditions),
          },
        ]
      : [],
  );
}

function newCondition(): ConditionItem {
  return { id: randomToken(6), left: "", type: "string", operator: "equals", right: "" };
}

function ValueInput({
  ariaLabel,
  value,
  placeholder,
  disabled,
  scope,
  onChange,
}: {
  ariaLabel: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (value: string) => void;
}) {
  if (scope) {
    return (
      <ExpressionField
        ariaLabel={ariaLabel}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        scope={scope}
        className="min-w-0 flex-1"
        onChange={onChange}
      />
    );
  }
  return (
    <Input
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      spellCheck={false}
      className={`min-w-0 flex-1 ${monoText}`}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ConditionsField({
  label,
  value,
  disabled,
  scope,
  onChange,
}: {
  label: string;
  value: JsonValue | undefined;
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (conditions: ConditionItem[]) => void;
}) {
  const conditions = conditionsOf(value);

  function update(id: string, patch: Partial<ConditionItem>) {
    onChange(conditions.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function changeType(item: ConditionItem, type: ConditionType) {
    const operators = conditionOperators[type];
    const operator = operators.some((option) => option.value === item.operator)
      ? item.operator
      : operators[0]!.value;
    update(item.id, { type, operator });
  }

  return (
    <div className="flex flex-col gap-2">
      {conditions.map((item, index) => {
        const name = `${label} ${index + 1}`;
        const operators = conditionOperators[item.type];
        const isUnary = operators.find((option) => option.value === item.operator)?.unary === true;
        return (
          <div
            key={item.id}
            className="border-edge-row flex flex-col gap-1.5 rounded-[7px] border-[0.5px] p-2.5"
          >
            <div className="flex items-center gap-1.5">
              <ValueInput
                ariaLabel={`${name} value`}
                value={item.left}
                placeholder="{{ trigger.body.status }}"
                disabled={disabled}
                scope={scope}
                onChange={(left) => update(item.id, { left })}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${name.toLowerCase()}`}
                disabled={disabled}
                onClick={() => onChange(conditions.filter((other) => other.id !== item.id))}
              >
                <CloseIcon />
              </Button>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-28 shrink-0">
                <OptionSelect
                  ariaLabel={`${name} type`}
                  value={item.type}
                  options={typeOptions}
                  disabled={disabled}
                  onChange={(type) => changeType(item, typeOf(type))}
                />
              </div>
              <div className="min-w-0 flex-1">
                <OptionSelect
                  ariaLabel={`${name} operator`}
                  value={item.operator}
                  options={operators}
                  disabled={disabled}
                  onChange={(operator) => update(item.id, { operator })}
                />
              </div>
            </div>
            {isUnary ? null : (
              <div className="flex">
                <ValueInput
                  ariaLabel={`${name} compared value`}
                  value={item.right}
                  placeholder={rightPlaceholders[item.type]}
                  disabled={disabled}
                  scope={scope}
                  onChange={(right) => update(item.id, { right })}
                />
              </div>
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || conditions.length >= maxConditions}
        onClick={() => onChange([...conditions, newCondition()])}
      >
        <AddIcon data-icon="inline-start" />
        Add condition
      </Button>
    </div>
  );
}

export function RulesField({
  value,
  disabled,
  scope,
  onChange,
}: {
  value: JsonValue | undefined;
  disabled: boolean;
  scope: ScopeSource | null;
  onChange: (rules: RuleItem[]) => void;
}) {
  const rules = rulesOf(value);

  function update(id: string, patch: Partial<RuleItem>) {
    onChange(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  }

  return (
    <div className="flex flex-col gap-2">
      {rules.map((rule, index) => (
        <div
          key={rule.id}
          className="border-edge-card bg-surface-card flex flex-col gap-2 rounded-[10px] border-[0.5px] p-2.5"
        >
          <div className="flex items-center gap-1.5">
            <Input
              aria-label={`Rule ${index + 1} output name`}
              value={rule.name}
              placeholder={`Rule ${index + 1}`}
              disabled={disabled}
              className="min-w-0 flex-1"
              onChange={(event) => update(rule.id, { name: event.target.value })}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove rule ${index + 1}`}
              disabled={disabled}
              onClick={() => onChange(rules.filter((other) => other.id !== rule.id))}
            >
              <CloseIcon />
            </Button>
          </div>
          <ConditionsField
            label={`Rule ${index + 1} condition`}
            value={rule.conditions}
            disabled={disabled}
            scope={scope}
            onChange={(conditions) => update(rule.id, { conditions })}
          />
          {rule.conditions.length > 1 ? (
            <OptionSelect
              ariaLabel={`Rule ${index + 1} matches when`}
              value={rule.combinator}
              options={combinatorOptions}
              disabled={disabled}
              onChange={(combinator) => update(rule.id, { combinator })}
            />
          ) : null}
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={disabled || rules.length >= maxRules}
        onClick={() =>
          onChange([
            ...rules,
            { id: randomToken(6), name: "", combinator: "and", conditions: [newCondition()] },
          ])
        }
      >
        <AddIcon data-icon="inline-start" />
        Add rule
      </Button>
    </div>
  );
}
