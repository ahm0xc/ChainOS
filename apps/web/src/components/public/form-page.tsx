import { CheckCircleIcon as CheckCircleBoldIcon } from "@solar-icons/react/bold/check-circle";
import { DangerCircleIcon } from "@solar-icons/react/outline/danger-circle";
import type { FormEvent } from "react";
import { useState } from "react";

import { OptionSelect } from "~/components/editor/config-fields";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import type { FormPage, SubmitOutcome } from "~/lib/runner/form";

type Values = Record<string, string | boolean>;

function initialValuesOf(page: FormPage): Values {
  const values: Values = {};
  for (const field of page.fields) values[field.name] = field.type === "checkbox" ? false : "";
  return values;
}

function FieldControl({
  field,
  value,
  disabled,
  onChange,
}: {
  field: FormPage["fields"][number];
  value: string | boolean;
  disabled: boolean;
  onChange: (value: string | boolean) => void;
}) {
  const id = `form-field-${field.name}`;

  if (field.type === "checkbox") {
    return (
      <Field>
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <Label htmlFor={id} className="font-normal">
            {field.label.trim() || field.name}
            {field.required ? <span className="text-fg-muted ms-1">*</span> : null}
          </Label>
        </div>
      </Field>
    );
  }

  let control;
  if (field.type === "textarea") {
    control = (
      <Textarea
        id={id}
        value={String(value)}
        placeholder={field.placeholder}
        disabled={disabled}
        rows={4}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  } else if (field.type === "select" && field.options.length > 0) {
    control = (
      <OptionSelect
        id={id}
        value={String(value)}
        options={field.options.map((option) => ({ value: option, label: option }))}
        disabled={disabled}
        onChange={(next) => onChange(next)}
      />
    );
  } else {
    control = (
      <Input
        id={id}
        type={field.type === "email" ? "email" : field.type === "number" ? "number" : "text"}
        value={String(value)}
        placeholder={field.placeholder}
        disabled={disabled}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {field.label.trim() || field.name}
        {field.required ? <span className="text-fg-muted ms-1">*</span> : null}
      </FieldLabel>
      {control}
    </Field>
  );
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function FormPageView({
  page,
  note,
  submit,
}: {
  page: FormPage;
  note: string | null;
  submit: (values: Record<string, unknown>) => Promise<SubmitOutcome>;
}) {
  const [values, setValues] = useState<Values>(() => initialValuesOf(page));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ title: string; message: string } | null>(null);

  function change(name: string, value: string | boolean) {
    setValues((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const outcome = await submit(values);
      if (outcome.ok) {
        if (outcome.redirectUrl && isHttpUrl(outcome.redirectUrl)) {
          window.location.assign(outcome.redirectUrl);
          return;
        }
        setDone({ title: outcome.completionTitle, message: outcome.completionMessage });
      } else {
        setError(outcome.error);
        setFieldErrors(outcome.fieldErrors);
      }
    } catch {
      setError("Something went wrong while submitting. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="bg-surface-main text-fg-secondary flex min-h-svh items-center justify-center p-6">
        <Card className="w-full max-w-[440px] flex-none text-center">
          <CardHeader>
            <span className="border-edge-tile bg-surface-tile text-fg-secondary shadow-tile mx-auto flex size-10 items-center justify-center rounded-[8px] border-[0.5px]">
              <CheckCircleBoldIcon className="size-5" />
            </span>
            <CardTitle className="pt-1.5">{done.title}</CardTitle>
            <CardDescription>{done.message || "Your response has been recorded."}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                setValues(initialValuesOf(page));
                setDone(null);
              }}
            >
              Submit another response
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="bg-surface-main text-fg-secondary flex min-h-svh flex-col items-center justify-center p-6">
      <Card className="w-full max-w-[440px] flex-none">
        <CardHeader>
          <CardTitle>{page.title}</CardTitle>
          {page.description ? <CardDescription>{page.description}</CardDescription> : null}
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
            {error ? (
              <Alert variant="destructive">
                <DangerCircleIcon />
                <AlertTitle>{error}</AlertTitle>
                {Object.keys(fieldErrors).length > 0 ? (
                  <AlertDescription>Fix the fields marked below and try again.</AlertDescription>
                ) : null}
              </Alert>
            ) : null}
            {page.fields.map((field) => (
              <div key={field.id} className="flex flex-col gap-1.5">
                <FieldControl
                  field={field}
                  value={values[field.name] ?? ""}
                  disabled={submitting}
                  onChange={(value) => change(field.name, value)}
                />
                {fieldErrors[field.name] ? (
                  <FieldError>{fieldErrors[field.name]}</FieldError>
                ) : null}
              </div>
            ))}
            {page.fields.length === 0 ? (
              <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
                This form has no fields yet.
              </p>
            ) : null}
            <Button type="submit" disabled={submitting || page.fields.length === 0}>
              {submitting ? <Spinner className="text-current" /> : null}
              Submit
            </Button>
          </form>
        </CardContent>
      </Card>
      {note ? (
        <p className="text-fg-muted mt-3 max-w-[440px] text-center text-[12.5px]/[18px] tracking-[-0.005em]">
          {note}
        </p>
      ) : null}
    </div>
  );
}
