import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type FormField = {
  id: string | null;
  ref: string | null;
  title: string | null;
  type: string | null;
  required: boolean;
  choices: string[];
  group: string | null;
};

function lastSegmentOf(href: string | null) {
  return href?.split("/").filter(Boolean).pop() ?? null;
}

function choiceLabelsOf(properties: JsonRecord | null) {
  return listOf(properties?.choices)
    .map((choice) => (isRecord(choice) ? stringOf(choice.label) : null))
    .filter((label): label is string => label !== null);
}

export function fieldsOf(fields: JsonValue | undefined, group: string | null = null): FormField[] {
  return listOf(fields).flatMap((field) => {
    if (!isRecord(field)) return [];
    const properties = isRecord(field.properties) ? field.properties : null;
    const validations = isRecord(field.validations) ? field.validations : null;
    const title = stringOf(field.title);
    return [
      {
        id: stringOf(field.id),
        ref: stringOf(field.ref),
        title,
        type: stringOf(field.type),
        required: validations?.required === true,
        choices: choiceLabelsOf(properties),
        group,
      },
      ...fieldsOf(properties?.fields, title),
    ];
  });
}

export function titlesOf(fields: FormField[]) {
  const titles = new Map<string, string>();
  for (const field of fields) {
    if (field.id && field.title) titles.set(field.id, field.title);
  }
  return titles;
}

export function formSummaryOf(item: JsonValue): JsonValue {
  if (!isRecord(item)) return item;
  const links = isRecord(item._links) ? item._links : null;
  const settings = isRecord(item.settings) ? item.settings : null;
  return {
    id: stringOf(item.id),
    title: stringOf(item.title),
    url: stringOf(links?.display),
    isPublic: typeof settings?.is_public === "boolean" ? settings.is_public : null,
    createdAt: stringOf(item.created_at),
    lastUpdatedAt: stringOf(item.last_updated_at),
  };
}

export function formOf(form: JsonValue): JsonRecord {
  if (!isRecord(form)) throw new Error("Typeform did not return a form.");
  const summary = formSummaryOf(form);
  const settings = isRecord(form.settings) ? form.settings : null;
  const workspace = isRecord(form.workspace) ? form.workspace : null;
  return {
    ...(isRecord(summary) ? summary : {}),
    type: stringOf(form.type),
    language: stringOf(settings?.language),
    workspaceId: lastSegmentOf(stringOf(workspace?.href)),
    fields: fieldsOf(form.fields),
    hiddenFields: listOf(form.hidden),
    form,
  };
}

export function workspaceOf(item: JsonValue): JsonValue {
  if (!isRecord(item)) return item;
  const forms = isRecord(item.forms) ? item.forms : null;
  return {
    id: stringOf(item.id),
    name: stringOf(item.name),
    formCount: numberOf(forms?.count),
    isShared: item.shared === true,
    isDefault: item.default === true,
  };
}

function choicesValueOf(choices: JsonValue | undefined): JsonValue {
  if (Array.isArray(choices)) {
    return choices.map((choice) => (isRecord(choice) ? (choice.label ?? null) : choice));
  }
  if (!isRecord(choices)) return [];
  const other = stringOf(choices.other);
  return [...listOf(choices.labels), ...(other ? [other] : [])];
}

export function answerValueOf(answer: JsonRecord): JsonValue {
  const type = stringOf(answer.type) ?? "";
  if (type === "choice") {
    const choice = isRecord(answer.choice) ? answer.choice : null;
    return choice?.label ?? choice?.other ?? null;
  }
  if (type === "choices") return choicesValueOf(answer.choices);
  return answer[type] ?? null;
}

function variablesOf(value: JsonValue | undefined): JsonRecord {
  if (isRecord(value)) return value;
  const variables: JsonRecord = {};
  for (const item of listOf(value)) {
    if (!isRecord(item)) continue;
    const key = stringOf(item.key);
    const type = stringOf(item.type);
    if (key) variables[key] = (type ? item[type] : null) ?? null;
  }
  return variables;
}

function metadataOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    userAgent: stringOf(value.user_agent),
    platform: stringOf(value.platform),
    browser: stringOf(value.browser),
    referer: stringOf(value.referer),
    networkId: stringOf(value.network_id),
  };
}

export function responseOf(response: JsonValue, titles: Map<string, string>): JsonRecord {
  if (!isRecord(response)) throw new Error("Typeform did not return a response.");
  const byRef: JsonRecord = {};
  const byTitle: JsonRecord = {};
  const answers = listOf(response.answers)
    .filter(isRecord)
    .map((answer) => {
      const field = isRecord(answer.field) ? answer.field : null;
      const fieldId = stringOf(field?.id);
      const ref = stringOf(field?.ref);
      const title = fieldId ? (titles.get(fieldId) ?? null) : null;
      const value = answerValueOf(answer);
      if (ref) byRef[ref] = value;
      if (title) byTitle[title] = value;
      return { fieldId, ref, title, type: stringOf(field?.type), value };
    });
  const calculated = isRecord(response.calculated) ? response.calculated : null;
  const submittedAt = stringOf(response.submitted_at);
  return {
    id: stringOf(response.token) ?? stringOf(response.response_id),
    landedAt: stringOf(response.landed_at),
    submittedAt: submittedAt?.startsWith("0001-") ? null : submittedAt,
    answers,
    byRef,
    byTitle,
    hidden: isRecord(response.hidden) ? response.hidden : {},
    variables: variablesOf(response.variables),
    score: numberOf(calculated?.score),
    metadata: metadataOf(response.metadata),
  };
}

function statsOf(value: JsonValue | undefined) {
  const stats = isRecord(value) ? value : null;
  return {
    responsesCount: numberOf(stats?.responses_count),
    totalVisits: numberOf(stats?.total_visits),
    uniqueVisits: numberOf(stats?.unique_visits),
    completionRate: numberOf(stats?.completion_rate),
    averageTime: numberOf(stats?.average_time),
  };
}

export function insightsOf(body: JsonValue): JsonRecord {
  const form = isRecord(body) && isRecord(body.form) ? body.form : null;
  return {
    ...statsOf(form?.summary),
    platforms: listOf(form?.platforms).map((platform) => ({
      platform: isRecord(platform) ? stringOf(platform.platform) : null,
      ...statsOf(platform),
    })),
    questions: listOf(isRecord(body) ? body.fields : null)
      .filter(isRecord)
      .map((field) => ({
        id: stringOf(field.id),
        ref: stringOf(field.ref),
        title: stringOf(field.title),
        type: stringOf(field.type),
        views: numberOf(field.views),
        dropoffs: numberOf(field.dropoffs),
      })),
  };
}
