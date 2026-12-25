import { parseTemplate, resolveJsonSource, textOf } from "../../expressions.ts";
import type { Evaluate, TemplatePart } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isOneExpression, splitParts, textOfParts, writtenPartsOf } from "../template-parts.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const maxTextLength = 4096;
export const maxCaptionLength = 1024;
export const maxButtons = 3;
export const maxRows = 10;
export const maxButtonTitle = 20;

const maxShortBodyLength = 1024;
const maxFrameLength = 60;
const maxRowTitle = 24;
const maxRowDescription = 72;
const maxReplyId = 256;
const maxRowId = 200;
const userIdPattern = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/;
const phonePattern = /^\+?[\d\s().-]{7,40}$/;
const linkPattern = /^https?:\/\//i;
const jsonSourcePattern = /^\s*(?:\[\s*["[{\]]|\{\s*["}])/;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = optionalTextOf(value);
  if (!text) throw new Error(message);
  return text;
}

export function limitedText(text: string, label: string, max: number) {
  const length = [...text].length;
  if (length > max) {
    throw new Error(
      `The ${label} is ${length} characters long, and WhatsApp allows at most ${max}.`,
    );
  }
  return text;
}

export function userIdOrPhoneOf(value: string) {
  if (userIdPattern.test(value)) return value;
  if (!phonePattern.test(value)) return null;
  const digits = value.replace(/\D/g, "").replace(/^00/, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

export function recipientOf(value: JsonValue | undefined): { to: string } | { recipient: string } {
  const text = requireText(value, "Enter the phone number to send to.");
  const id = userIdOrPhoneOf(text);
  if (!id) {
    throw new Error(
      `${text} is not a phone number. Write it with its country code, such as +1 555 010 0000.`,
    );
  }
  return userIdPattern.test(id) ? { recipient: id } : { to: id };
}

export function sendersOf(value: JsonValue | undefined) {
  return (optionalTextOf(value) ?? "")
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const sender = userIdOrPhoneOf(item);
      if (!sender) throw new Error(`${item} in Only these senders is not a phone number.`);
      return sender;
    });
}

export function messageIdOf(value: JsonValue | undefined) {
  const text = requireText(value, "Enter a message ID.");
  if (/\s/.test(text)) {
    throw new Error(`${text} is not a message ID. It looks like wamid.HBgL...`);
  }
  return text;
}

export function linkOf(value: JsonValue | undefined, label: string) {
  const text = requireText(value, `Enter the ${label}.`);
  if (!linkPattern.test(text) || !URL.canParse(text)) {
    throw new Error(`The ${label} must be a full address starting with https://.`);
  }
  return text;
}

export function isLink(value: string) {
  return linkPattern.test(value);
}

function coordinateOf(value: JsonValue | undefined, label: string, limit: number) {
  const text = requireText(value, `Enter the ${label}.`);
  const number = Number(text);
  if (!Number.isFinite(number) || Math.abs(number) > limit) {
    throw new Error(`The ${label} must be a number from -${limit} to ${limit}.`);
  }
  return number;
}

export function locationOf(config: {
  latitude: JsonValue;
  longitude: JsonValue;
  name: JsonValue;
  address: JsonValue;
}): JsonRecord {
  const name = optionalTextOf(config.name);
  const address = optionalTextOf(config.address);
  return {
    latitude: coordinateOf(config.latitude, "latitude", 90),
    longitude: coordinateOf(config.longitude, "longitude", 180),
    ...(name ? { name } : {}),
    ...(address ? { address } : {}),
  };
}

function parsedJsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string" || !jsonSourcePattern.test(value)) {
    return value ?? null;
  }
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
  }
}

function itemsOf(value: JsonValue | undefined, label: string): JsonValue[] {
  const parsed = parsedJsonOf(value, label);
  if (Array.isArray(parsed)) return parsed;
  if (isRecord(parsed)) return [parsed];
  return textOf(parsed ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

async function writtenItemsOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
  itemOf: (line: TemplatePart[]) => Promise<JsonValue>,
): Promise<JsonValue> {
  const parts = writtenPartsOf(source);
  if (!parts) return value;
  const written = String(source).trim();
  if (jsonSourcePattern.test(written)) return resolveJsonSource(written, evaluate);
  const items: JsonValue[] = [];
  for (const line of splitParts(parts, /\n/)) {
    const item = await itemOf(line);
    if (item !== null) items.push(item);
  }
  return items;
}

async function cellTextsOf(cells: TemplatePart[][], evaluate: Evaluate) {
  const texts: string[] = [];
  for (const cell of cells) texts.push(await textOfParts(cell, evaluate));
  return texts;
}

export function choiceSourceOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
) {
  return writtenItemsOf(source, value, evaluate, async (line) => {
    const cells = await cellTextsOf(splitParts(line, /\|/), evaluate);
    if (cells.length === 1 && !cells[0]) return null;
    const [title = "", id = "", ...description] = cells;
    return { title, id, description: description.join(" | ") };
  });
}

export function variableSourceOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
): Promise<JsonValue> {
  if (typeof source === "string" && isOneExpression(parseTemplate(source))) {
    const isOneVariable =
      typeof value === "string" && value.trim() && !jsonSourcePattern.test(value);
    return Promise.resolve(isOneVariable ? [value.trim()] : value);
  }
  return writtenItemsOf(source, value, evaluate, async (line) => {
    const isEmptyLine = line.every((part) => part.kind === "text" && !part.value.trim());
    return isEmptyLine ? null : textOfParts(line, evaluate);
  });
}

function choiceOf(item: JsonValue) {
  if (isRecord(item)) {
    return {
      title: textOf(item.title ?? "").trim(),
      id: textOf(item.id ?? "").trim(),
      description: textOf(item.description ?? "").trim(),
    };
  }
  const [title = "", id = "", ...description] = textOf(item)
    .split("|")
    .map((part) => part.trim());
  return { title, id, description: description.join(" | ") };
}

function choicesOf(
  value: JsonValue | undefined,
  kind: { name: string; label: string; max: number; titleMax: number; idMax: number },
) {
  const choices = itemsOf(value, kind.label)
    .map(choiceOf)
    .map((choice) => ({ ...choice, id: choice.id || choice.title }));
  if (choices.length === 0) throw new Error(`Add at least one ${kind.name}.`);
  if (choices.length > kind.max) {
    throw new Error(`WhatsApp allows at most ${kind.max} ${kind.name}s.`);
  }
  for (const choice of choices) {
    if (!choice.title) throw new Error(`Every ${kind.name} needs a title.`);
    limitedText(choice.title, `title of the ${kind.name} ${choice.title}`, kind.titleMax);
    limitedText(choice.id, `ID of the ${kind.name} ${choice.title}`, kind.idMax);
  }
  if (new Set(choices.map((choice) => choice.id)).size !== choices.length) {
    throw new Error(`Every ${kind.name} needs its own ID.`);
  }
  return choices;
}

export type InteractiveConfig = {
  type: "reply" | "list" | "link";
  body: JsonValue;
  header: JsonValue;
  footer: JsonValue;
  buttons: JsonValue;
  buttonText: JsonValue;
  rows: JsonValue;
  linkText: JsonValue;
  url: JsonValue;
};

function actionOf(config: InteractiveConfig): { type: string; action: JsonRecord } {
  if (config.type === "reply") {
    const choices = choicesOf(config.buttons, {
      name: "button",
      label: "Buttons",
      max: maxButtons,
      titleMax: maxButtonTitle,
      idMax: maxReplyId,
    });
    if (new Set(choices.map((choice) => choice.title)).size !== choices.length) {
      throw new Error("Every button needs its own title.");
    }
    return {
      type: "button",
      action: {
        buttons: choices.map(({ id, title }) => ({ type: "reply", reply: { id, title } })),
      },
    };
  }
  if (config.type === "list") {
    const button = requireText(
      config.buttonText,
      "Enter the text of the button that opens the list.",
    );
    const rows = choicesOf(config.rows, {
      name: "row",
      label: "Rows",
      max: maxRows,
      titleMax: maxRowTitle,
      idMax: maxRowId,
    });
    return {
      type: "list",
      action: {
        button: limitedText(button, "list button text", maxButtonTitle),
        sections: [
          {
            title: "Options",
            rows: rows.map(({ id, title, description }) => ({
              id,
              title,
              ...(description
                ? {
                    description: limitedText(
                      description,
                      `description of the row ${title}`,
                      maxRowDescription,
                    ),
                  }
                : {}),
            })),
          },
        ],
      },
    };
  }
  const label = requireText(config.linkText, "Enter the text of the link button.");
  return {
    type: "cta_url",
    action: {
      name: "cta_url",
      parameters: {
        display_text: limitedText(label, "link button text", maxButtonTitle),
        url: linkOf(config.url, "link"),
      },
    },
  };
}

export function interactiveOf(config: InteractiveConfig): JsonRecord {
  const body = requireText(config.body, "Enter the message.");
  const header = optionalTextOf(config.header);
  const footer = optionalTextOf(config.footer);
  const { type, action } = actionOf(config);
  return {
    type,
    ...(header
      ? { header: { type: "text", text: limitedText(header, "header", maxFrameLength) } }
      : {}),
    body: {
      text: limitedText(body, "message", type === "list" ? maxTextLength : maxShortBodyLength),
    },
    ...(footer ? { footer: { text: limitedText(footer, "footer", maxFrameLength) } } : {}),
    action,
  };
}

function textParameterOf(value: JsonValue, name?: string): JsonRecord {
  const text = textOf(value);
  if (!text.trim()) throw new Error("A template variable is empty.");
  return { type: "text", ...(name ? { parameter_name: name } : {}), text };
}

export function textParametersOf(value: JsonValue | undefined, label: string): JsonRecord[] {
  if (isBlank(value)) return [];
  const parsed = parsedJsonOf(value, label);
  if (isRecord(parsed)) {
    return Object.entries(parsed).map(([name, item]) => textParameterOf(item, name));
  }
  return itemsOf(parsed, label).map((item) => textParameterOf(item));
}

const buttonKinds = ["url", "quick_reply", "copy_code"];

const unreadableButtonVariable =
  "Write each button variable as position | url, quick_reply or copy_code | value, such as 0 | url | order-123. The first button is at position 0.";

export function buttonVariableSourceOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
) {
  return writtenItemsOf(source, value, evaluate, async (line) => {
    const cells = splitParts(line, /\|/);
    const texts = await cellTextsOf(cells, evaluate);
    if (cells.length === 1) {
      if (!texts[0]) return null;
      if (!isOneExpression(line)) throw new Error(unreadableButtonVariable);
      return texts[0];
    }
    const [index = "", second = "", ...rest] = texts;
    return rest.length > 0
      ? { index, type: second, value: rest.join("|") }
      : { index, type: "url", value: second };
  });
}

function buttonVariableOf(item: JsonValue): JsonRecord {
  let fields: string[];
  if (isRecord(item)) {
    fields = [item.index, item.type ?? "url", item.value].map((part) => textOf(part ?? "").trim());
  } else {
    const parts = textOf(item)
      .split("|")
      .map((part) => part.trim());
    fields =
      parts.length > 2
        ? [parts[0]!, parts[1]!, parts.slice(2).join("|")]
        : [parts[0]!, "url", parts[1] ?? ""];
  }
  const [index = "", type = "", value = ""] = fields;
  if (!/^\d$/.test(index) || !buttonKinds.includes(type) || !value) {
    throw new Error(unreadableButtonVariable);
  }
  const parameter: JsonRecord =
    type === "quick_reply"
      ? { type: "payload", payload: value }
      : type === "copy_code"
        ? { type: "coupon_code", coupon_code: value }
        : { type: "text", text: value };
  return { type: "button", sub_type: type, index, parameters: [parameter] };
}

export function buttonVariablesOf(value: JsonValue | undefined) {
  if (isBlank(value)) return [];
  return itemsOf(value, "Button variables").map(buttonVariableOf);
}

export function languageOf(value: JsonValue | undefined) {
  const code = requireText(value, "Enter the template language code, such as en_US.");
  if (!/^[a-z]{2,3}(?:_[A-Za-z]{2,4})?$/.test(code)) {
    throw new Error(`${code} is not a language code. Use one such as en, en_US or pt_BR.`);
  }
  return code;
}

export function mediaIdOf(value: JsonValue | undefined) {
  const id = isRecord(value)
    ? stringOf(value.mediaId)
    : requireText(value, "Enter a media ID, such as {{ trigger.file.mediaId }}.");
  if (!id || !/^\d{1,40}$/.test(id)) {
    throw new Error("Pass a WhatsApp media ID, such as {{ trigger.file.mediaId }}.");
  }
  return id;
}
