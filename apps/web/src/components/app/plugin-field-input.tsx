import type { RegisteredInstall } from "@repo/engine/registry";

import { Input } from "~/components/ui/input";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";

export function valuesOf(form: HTMLFormElement, fieldNames: string[]) {
  const data = new FormData(form);
  return Object.fromEntries(
    fieldNames.map((name) => [name, String(data.get(`value-${name}`) ?? "")]),
  );
}

export function PluginFieldInput({
  field,
  idPrefix = "plugin",
  defaultValue,
  placeholder = field.placeholder,
}: {
  field: RegisteredInstall["fields"][number];
  idPrefix?: string;
  defaultValue?: string;
  placeholder?: string;
}) {
  if (field.kind === "select") {
    return (
      <NativeSelect
        id={`${idPrefix}-${field.name}`}
        name={`value-${field.name}`}
        defaultValue={defaultValue}
        className="w-full"
      >
        {field.options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    );
  }
  return (
    <Input
      id={`${idPrefix}-${field.name}`}
      name={`value-${field.name}`}
      type={field.kind === "secret" ? "password" : "text"}
      defaultValue={defaultValue}
      placeholder={placeholder}
      maxLength={8192}
      autoComplete="off"
      spellCheck={false}
      className={field.kind === "secret" ? undefined : "font-mono"}
    />
  );
}
