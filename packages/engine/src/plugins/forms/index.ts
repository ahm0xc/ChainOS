import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import {
  callForms,
  formsBodyReadScope,
  formsBodyScope,
  formsResponsesScope,
  tryFetchForm,
} from "./api.ts";
import type { FormsCall } from "./api.ts";
import {
  customWatchIdOf,
  descriptionModes,
  emailCollectionTypes,
  formIdOf,
  idOf,
  isBlank,
  itemTypes,
  jsonListOf,
  listOf,
  optionValuesOf,
  questionTypes,
  quizChoices,
  ratingIcons,
  requiredText,
  rfc3339Of,
  stringOf,
  topicNameOf,
  triggerEventTypes,
  watchEventTypes,
  wholeNumberOf,
} from "./input.ts";
import {
  batchUpdateOutput,
  deletedItemOutput,
  deletedWatchOutput,
  formEventOutput,
  formOutput,
  movedItemOutput,
  publishSettingsOutput,
  responseOutput,
  responsesOutput,
  watchOutput,
  watchesOutput,
} from "./outputs.ts";
import { formsSamples } from "./samples.ts";
import { formOf, questionMapOf, responseOf, watchOf } from "./shape.ts";
import type { FormQuestionInfo } from "./shape.ts";
import { ensureWatch, holdWatch, keepWatchAlive, releaseWatch, storedWatchesOf } from "./watch.ts";
import type { Watch, WatchEvent } from "./watch.ts";

type CallContext = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

const defaultResponsesLimit = 100;
const maxResponsesLimit = 5000;
const maxPageSize = 5000;

const choiceQuestionTypes: Record<string, "RADIO" | "CHECKBOX" | "DROP_DOWN"> = {
  radio: "RADIO",
  checkbox: "CHECKBOX",
  dropdown: "DROP_DOWN",
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const formField: FieldSpec = {
  kind: "text",
  name: "formId",
  label: "Form",
  placeholder: "https://docs.google.com/forms/d/.../edit",
  help: "The editor link or the ID from /forms/d/<formId>/edit.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxResponsesLimit}. Default ${defaultResponsesLimit}.`,
};

function callOf(context: CallContext, scope: string): FormsCall {
  return { http: context.http, installed: context.installed, signal: context.signal, scope };
}

function requireForm(config: Record<string, JsonValue | undefined>) {
  return isBlank(config.formId) ? "Enter a form ID or link." : null;
}

function isSameText(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function decodePubSubData(encoded: string | null): JsonValue {
  if (!encoded) return null;
  try {
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    try {
      return JSON.parse(decoded) as JsonValue;
    } catch {
      return decoded;
    }
  } catch {
    return encoded;
  }
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

async function fetchForm(context: CallContext, formId: string, scope = formsBodyReadScope) {
  return callForms({
    ...callOf(context, scope),
    request: { path: `/${encodeURIComponent(formId)}` },
  });
}

async function tryQuestionMap(
  context: CallContext,
  formId: string,
): Promise<Map<string, FormQuestionInfo>> {
  const form = await tryFetchForm(callOf(context, formsBodyReadScope), formId);
  return form ? questionMapOf(form) : new Map();
}

async function resolveItemIndex(
  context: CallContext,
  formId: string,
  by: "index" | "itemId",
  rawIndex: JsonValue,
  rawItemId: JsonValue,
): Promise<{ index: number; revisionId: string | null }> {
  if (by === "index") {
    return { index: wholeNumberOf(rawIndex, "Index", { min: 0, max: 5000 }), revisionId: null };
  }
  const itemId = idOf(rawItemId, "item ID");
  const current = await fetchForm(context, formId, formsBodyScope);
  const items = isRecord(current) ? listOf(current.items) : [];
  const index = items.findIndex((item) => isRecord(item) && item.itemId === itemId);
  if (index < 0) throw new Error(`Form ${formId} has no item with ID ${itemId}.`);
  return { index, revisionId: isRecord(current) ? stringOf(current.revisionId) : null };
}

function watchEventsOf(eventType: (typeof triggerEventTypes)[number]): WatchEvent[] {
  return eventType === "ANY" ? ["RESPONSES", "SCHEMA"] : [eventType];
}

function itemPayloadOf(config: {
  questionType: (typeof questionTypes)[number];
  title: string;
  description: string;
  required: "no" | "yes";
  options: JsonValue;
  shuffle: "no" | "yes";
  includeOther: "no" | "yes";
  scaleLow: JsonValue;
  scaleHigh: JsonValue;
  scaleLowLabel: JsonValue;
  scaleHighLabel: JsonValue;
  ratingScaleLevel: JsonValue;
  ratingIcon: (typeof ratingIcons)[number];
  gridRows: JsonValue;
  gridColumns: JsonValue;
  includeYear: "yes" | "no";
  includeTime: "no" | "yes";
  duration: "no" | "yes";
}): JsonRecord {
  const baseItem: JsonRecord = {
    title: config.title,
    ...(config.description ? { description: config.description } : {}),
  };

  if (config.questionType === "radio_grid" || config.questionType === "checkbox_grid") {
    const columnType = config.questionType === "checkbox_grid" ? "CHECKBOX" : "RADIO";
    const rows = optionValuesOf(config.gridRows, "row");
    const columns = optionValuesOf(config.gridColumns, "column");
    return {
      ...baseItem,
      questionGroupItem: {
        grid: {
          ...(config.shuffle === "yes" ? { shuffleQuestions: true } : {}),
          columns: {
            type: columnType,
            options: columns.map((value) => ({ value })),
          },
        },
        questions: rows.map((rowTitle) => ({
          ...(config.required === "yes" ? { required: true } : {}),
          rowQuestion: { title: rowTitle },
        })),
      },
    };
  }

  const question: JsonRecord = {};
  if (config.required === "yes") question.required = true;

  if (config.questionType === "short_text" || config.questionType === "paragraph") {
    question.textQuestion = config.questionType === "paragraph" ? { paragraph: true } : {};
  } else if (config.questionType in choiceQuestionTypes) {
    const choiceType = choiceQuestionTypes[config.questionType]!;
    const options: JsonRecord[] = optionValuesOf(config.options, "option").map((value) => ({
      value,
    }));
    if (config.includeOther === "yes" && choiceType !== "DROP_DOWN") {
      options.push({ isOther: true });
    }
    question.choiceQuestion = {
      type: choiceType,
      options,
      ...(config.shuffle === "yes" ? { shuffle: true } : {}),
    };
  } else if (config.questionType === "scale") {
    const low = wholeNumberOf(config.scaleLow, "Low value", { min: 0, max: 1, fallback: 1 });
    const high = wholeNumberOf(config.scaleHigh, "High value", { min: 2, max: 10, fallback: 5 });
    if (low >= high) throw new Error("High value must be greater than Low value.");
    const lowLabel = textOf(config.scaleLowLabel).trim();
    const highLabel = textOf(config.scaleHighLabel).trim();
    question.scaleQuestion = {
      low,
      high,
      ...(lowLabel ? { lowLabel } : {}),
      ...(highLabel ? { highLabel } : {}),
    };
  } else if (config.questionType === "rating") {
    const ratingScaleLevel = wholeNumberOf(config.ratingScaleLevel, "Rating scale", {
      min: 3,
      max: 10,
      fallback: 5,
    });
    question.ratingQuestion = {
      ratingScaleLevel,
      iconType: config.ratingIcon,
    };
  } else if (config.questionType === "date") {
    question.dateQuestion = {
      includeYear: config.includeYear === "yes",
      includeTime: config.includeTime === "yes",
    };
  } else {
    question.timeQuestion = {
      duration: config.duration === "yes",
    };
  }

  return {
    ...baseItem,
    questionItem: { question },
  };
}

export const formsPlugin = definePlugin({
  id: "forms",
  name: "Google Forms",
  description: "Create and update Google Forms, read responses, and react to form notifications.",
  icon: "GoogleFormsLogo",
  hosts: ["forms.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Google Forms account",
      description:
        "Create and update forms, read responses and react to changes in one Google account.",
      setupGuide: "/plugins/google-forms/#set-up",
      setup: googleSetup({ name: "Google Forms API", id: "forms.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "Google Forms API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [formsBodyScope, formsResponsesScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    form_event: {
      kind: "webhook",
      label: "Form Event",
      description:
        "Start the workflow when a Google Forms Pub/Sub push notification arrives for new responses or schema changes.",
      keyPrefix: "forms_event",
      install: "account",
      docs: {
        result:
          "{ messageId, publishTime, subscription, formId, eventType, watchId, attributes, data, payload }. Google Forms notifications only carry IDs, so add a List Responses node after this trigger to fetch the submitted answers. Watches expire after 7 days. ChainOS renews the ones for a trigger with a topic while the workflow is on.",
      },
      output: formEventOutput,
      sample: formsSamples.form_event,
      config: z.object({
        formId: z.json().default(""),
        eventType: z.enum(triggerEventTypes).default("RESPONSES"),
        topicName: z.json().default(""),
        verificationToken: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "eventType",
          label: "Events",
          options: [
            { value: "RESPONSES", label: "New or updated responses" },
            { value: "SCHEMA", label: "Form title or question changes" },
            { value: "ANY", label: "Both response and form changes" },
          ],
        },
        {
          kind: "text",
          name: "topicName",
          label: "Pub/Sub topic (optional)",
          placeholder: "projects/my-project/topics/forms-events",
          help: "Optional. When set, turning the workflow on creates the Google Forms watch (or renews an existing one), ChainOS keeps it renewed, and turning it off deletes a watch it created once no other workflow uses it. Grant Pub/Sub Publisher to forms-notifications@system.gserviceaccount.com.",
        },
        {
          kind: "text",
          name: "verificationToken",
          label: "Push token (optional)",
          placeholder: "my-secret-token",
          help: "Optional. When set, the Pub/Sub push endpoint URL must include ?token=<value>.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (!isBlank(config.topicName)) {
          try {
            topicNameOf(config.topicName ?? "");
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        }
        return null;
      },
      method: () => "POST",
      parse: ({ request, config }) => {
        const expectedToken = textOf(config.verificationToken).trim();
        if (expectedToken) {
          const received = request.query.token ?? "";
          if (!received || !isSameText(received, expectedToken)) {
            return answerOf(401, { error: "The push verification token does not match." });
          }
        }
        if (!isRecord(request.body) || !isRecord(request.body.message)) {
          throw new Error("The request is not a Google Cloud Pub/Sub push message.");
        }
        const message = request.body.message;
        const attributes = isRecord(message.attributes) ? message.attributes : {};
        const decoded = decodePubSubData(stringOf(message.data));
        const decodedRecord = isRecord(decoded) ? decoded : null;
        const eventFormId =
          stringOf(attributes.formId) ?? (decodedRecord ? stringOf(decodedRecord.formId) : null);
        const eventType =
          stringOf(attributes.eventType) ??
          (decodedRecord ? stringOf(decodedRecord.eventType) : null);
        const watchId = stringOf(attributes.watchId);

        if (!isBlank(config.formId)) {
          let wantedFormId: string;
          try {
            wantedFormId = formIdOf(config.formId);
          } catch {
            return answerOf(200, { skipped: true });
          }
          if (!eventFormId || eventFormId !== wantedFormId) {
            return answerOf(200, { skipped: true });
          }
        }
        if (config.eventType !== "ANY" && (!eventType || eventType !== config.eventType)) {
          return answerOf(200, { skipped: true });
        }

        return {
          dedupeKey: stringOf(message.messageId) ?? undefined,
          payload: {
            messageId: stringOf(message.messageId),
            publishTime: stringOf(message.publishTime),
            subscription: stringOf(request.body.subscription),
            formId: eventFormId,
            eventType,
            watchId,
            attributes,
            data: decoded,
            payload: request.body,
          },
        };
      },
      enable: async ({ config, installed, http, signal, storage, webhookUrl }) => {
        if (isBlank(config.topicName)) return null;
        const formId = formIdOf(config.formId);
        const topicName = topicNameOf(config.topicName);
        const call = { http, installed, signal };
        const target = { call, storage, formId, user: webhookUrl };
        const watches: Watch[] = [];
        try {
          for (const eventType of watchEventsOf(config.eventType)) {
            const watch = await ensureWatch(call, formId, topicName, eventType);
            if (!watch) continue;
            watches.push(watch);
            await holdWatch(target, watch);
          }
        } catch (error) {
          for (const watch of watches) await releaseWatch(target, watch).catch(() => undefined);
          throw error;
        }
        return { formId, watches };
      },
      renew: async ({ config, installed, http, signal, storage, webhookUrl, state }) => {
        if (isBlank(config.topicName) || !isRecord(state)) return;
        const formId = stringOf(state.formId);
        if (!formId) return;
        const topicName = topicNameOf(config.topicName);
        const target = { call: { http, installed, signal }, storage, formId, user: webhookUrl };
        const stored = storedWatchesOf(state);
        const watches: Watch[] = [];
        for (const eventType of watchEventsOf(config.eventType)) {
          const previous = stored.find((watch) => watch.eventType === eventType);
          const watch = await keepWatchAlive(target, topicName, eventType, previous);
          if (watch) watches.push(watch);
        }
        const isSame =
          watches.length === stored.length &&
          watches.every((watch) => stored.some((item) => item.watchId === watch.watchId));
        return isSame ? undefined : { formId, watches };
      },
      disable: async ({ installed, http, signal, storage, webhookUrl, state }) => {
        if (!isRecord(state)) return;
        const formId = stringOf(state.formId);
        if (!formId) return;
        const target = { call: { http, installed, signal }, storage, formId, user: webhookUrl };
        const watches = new Map(storedWatchesOf(state).map((watch) => [watch.watchId, watch]));
        for (const watch of watches.values()) await releaseWatch(target, watch);
      },
    },
  },
  actions: {
    get_form: {
      label: "Get Form",
      description: "Read a Google Form's title, settings, publish state, and questions.",
      keyPrefix: "forms_form",
      install: "account",
      docs: {
        result:
          "{ id, title, documentTitle, description, responderUrl, editUrl, linkedSheetId, revisionId, isQuiz, emailCollectionType, isPublished, isAcceptingResponses, items, questions, form }.",
      },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({ formId: z.json().default("") }),
      fields: [formField],
      validate: requireForm,
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const body = await fetchForm({ http, installed, signal }, formId, formsBodyReadScope);
        return { output: formOf(body) };
      },
    },
    create_form: {
      label: "Create Form",
      description: "Create a new Google Form.",
      keyPrefix: "forms_create",
      install: "account",
      docs: {
        result:
          "The created form in the same shape as Get Form. Set Publish immediately to Yes if you want responderUrl to accept submissions right away.",
      },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({
        title: z.json().default(""),
        documentTitle: z.json().default(""),
        description: z.json().default(""),
        publish: z.enum(["no", "yes"]).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "title",
          label: "Title",
          placeholder: "Customer Feedback",
          help: "The title respondents see at the top of the form.",
        },
        {
          kind: "text",
          name: "documentTitle",
          label: "Drive file name (optional)",
          placeholder: "Customer Feedback Survey",
          help: "Optional. The file name shown in Google Drive. Defaults to Title.",
        },
        {
          kind: "textarea",
          name: "description",
          label: "Description (optional)",
          rows: 3,
          placeholder: "Tell us how we did.",
        },
        {
          kind: "select",
          name: "publish",
          label: "Publish immediately",
          options: yesNoOptions,
          help: "Google Forms created through the API start unpublished until published.",
        },
      ],
      validate: (config) => (isBlank(config.title) ? "Enter a form title." : null),
      run: async ({ config, http, installed, signal }) => {
        const title = requiredText(config.title, "a form title");
        const documentTitle = textOf(config.documentTitle).trim();
        const description = textOf(config.description).trim();
        const info: JsonRecord = { title };
        if (documentTitle) info.documentTitle = documentTitle;
        const created = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: "",
            json: { info },
          },
        });
        if (!isRecord(created) || typeof created.formId !== "string") {
          return { output: formOf(created) };
        }
        let current: JsonValue = created;
        const warnings: string[] = [];

        if (description) {
          try {
            const updated = await callForms({
              http,
              installed,
              signal,
              scope: formsBodyScope,
              request: {
                method: "POST",
                path: `/${encodeURIComponent(created.formId)}:batchUpdate`,
                json: {
                  includeFormInResponse: true,
                  requests: [
                    {
                      updateFormInfo: {
                        info: { description },
                        updateMask: "description",
                      },
                    },
                  ],
                },
              },
            });
            if (isRecord(updated) && isRecord(updated.form)) current = updated.form;
          } catch (error) {
            warnings.push(
              `Form created, but setting the description failed: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }

        if (config.publish === "yes") {
          try {
            await callForms({
              http,
              installed,
              signal,
              scope: formsBodyScope,
              request: {
                method: "POST",
                path: `/${encodeURIComponent(created.formId)}:setPublishSettings`,
                json: {
                  publishSettings: {
                    publishState: { isPublished: true, isAcceptingResponses: true },
                  },
                  updateMask: "publishState",
                },
              },
            });
            current = await fetchForm({ http, installed, signal }, created.formId, formsBodyScope);
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(
              [
                `The form was created with the ID ${created.formId}, but publishing it failed: ${reason}`,
                ...warnings,
                "Publish it with Set Publish Settings instead of running Create Form again, which would make a second form.",
              ].join(" "),
            );
          }
        }

        return {
          output: formOf(current, warnings.length > 0 ? warnings.join(" ") : null),
        };
      },
    },
    update_form: {
      label: "Update Form",
      description: "Update a Google Form's title, description, email collection, or quiz setting.",
      keyPrefix: "forms_update",
      install: "account",
      docs: {
        result: "The updated form in the same shape as Get Form.",
      },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({
        formId: z.json().default(""),
        title: z.json().default(""),
        descriptionMode: z.enum(descriptionModes).default("set"),
        description: z.json().default(""),
        emailCollectionType: z.enum(emailCollectionTypes).default("keep"),
        isQuiz: z.enum(quizChoices).default("keep"),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "title",
          label: "New title (optional)",
          placeholder: "Updated Feedback Form",
        },
        {
          kind: "select",
          name: "descriptionMode",
          label: "Description",
          options: [
            { value: "keep", label: "Keep current description" },
            { value: "set", label: "Set description" },
            { value: "clear", label: "Clear description" },
          ],
        },
        {
          kind: "textarea",
          name: "description",
          label: "New description",
          rows: 3,
          showWhen: { field: "descriptionMode", equals: ["set"] },
        },
        {
          kind: "select",
          name: "emailCollectionType",
          label: "Email collection",
          options: [
            { value: "keep", label: "Keep current setting" },
            { value: "DO_NOT_COLLECT", label: "Do not collect" },
            { value: "VERIFIED", label: "Verified Google account email" },
            { value: "RESPONDER_INPUT", label: "Responder input" },
          ],
        },
        {
          kind: "select",
          name: "isQuiz",
          label: "Quiz mode",
          options: [
            { value: "keep", label: "Keep current setting" },
            { value: "yes", label: "Make this a quiz" },
            { value: "no", label: "Turn quiz mode off" },
          ],
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        const mode = String(config.descriptionMode ?? "set");
        const changingDescription =
          mode === "clear" || (mode === "set" && !isBlank(config.description));
        const noInfo = isBlank(config.title) && !changingDescription;
        const noSettings =
          (config.emailCollectionType ?? "keep") === "keep" && (config.isQuiz ?? "keep") === "keep";
        return noInfo && noSettings ? "Change at least one field or setting." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const requests: JsonRecord[] = [];
        const info: JsonRecord = {};
        const infoMasks: string[] = [];
        const title = textOf(config.title).trim();
        const description = textOf(config.description).trim();
        if (title) {
          info.title = title;
          infoMasks.push("title");
        }
        if (config.descriptionMode === "clear") {
          info.description = "";
          infoMasks.push("description");
        } else if (config.descriptionMode === "set" && description) {
          info.description = description;
          infoMasks.push("description");
        }
        if (infoMasks.length > 0) {
          requests.push({
            updateFormInfo: {
              info,
              updateMask: infoMasks.join(","),
            },
          });
        }

        const settings: JsonRecord = {};
        const settingsMasks: string[] = [];
        if (config.emailCollectionType !== "keep") {
          settings.emailCollectionType = config.emailCollectionType;
          settingsMasks.push("emailCollectionType");
        }
        if (config.isQuiz !== "keep") {
          settings.quizSettings = { isQuiz: config.isQuiz === "yes" };
          settingsMasks.push("quizSettings.isQuiz");
        }
        if (settingsMasks.length > 0) {
          requests.push({
            updateSettings: {
              settings,
              updateMask: settingsMasks.join(","),
            },
          });
        }
        if (requests.length === 0) throw new Error("Change at least one field or setting.");

        const updated = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: { includeFormInResponse: true, requests },
          },
        });
        const form = isRecord(updated) && isRecord(updated.form) ? updated.form : null;
        if (form) return { output: formOf(form) };
        return {
          output: formOf(await fetchForm({ http, installed, signal }, formId, formsBodyScope)),
        };
      },
    },
    set_publish_settings: {
      label: "Set Publish Settings",
      description: "Publish or unpublish a form, and control whether it accepts responses.",
      keyPrefix: "forms_publish",
      install: "account",
      docs: {
        result: "{ formId, isPublished, isAcceptingResponses }.",
      },
      output: publishSettingsOutput,
      sample: formsSamples.publish_settings,
      config: z.object({
        formId: z.json().default(""),
        isPublished: z.enum(["yes", "no"]).default("yes"),
        isAcceptingResponses: z.enum(["yes", "no"]).default("yes"),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "isPublished",
          label: "Published",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "isAcceptingResponses",
          label: "Accepting responses",
          options: yesNoOptions,
          help: "Cannot be Yes when Published is No.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (config.isPublished === "no" && config.isAcceptingResponses === "yes") {
          return "A form cannot accept responses while Published is No.";
        }
        return null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const isPublished = config.isPublished === "yes";
        const isAcceptingResponses = config.isAcceptingResponses === "yes";
        if (!isPublished && isAcceptingResponses) {
          throw new Error("A form cannot accept responses while Published is No.");
        }
        const body = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:setPublishSettings`,
            json: {
              publishSettings: {
                publishState: { isPublished, isAcceptingResponses },
              },
              updateMask: "publishState",
            },
          },
        });
        const state =
          isRecord(body) &&
          isRecord(body.publishSettings) &&
          isRecord(body.publishSettings.publishState)
            ? body.publishSettings.publishState
            : null;
        return {
          output: {
            formId: (isRecord(body) ? stringOf(body.formId) : null) ?? formId,
            isPublished: typeof state?.isPublished === "boolean" ? state.isPublished : isPublished,
            isAcceptingResponses:
              typeof state?.isAcceptingResponses === "boolean"
                ? state.isAcceptingResponses
                : isAcceptingResponses,
          },
        };
      },
    },
    add_question: {
      label: "Add Question",
      description:
        "Add a question item (text, choices, scale, rating, date, time, or grid) to a Google Form.",
      keyPrefix: "forms_question",
      install: "account",
      docs: {
        result: "The updated form in the same shape as Get Form.",
      },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({
        formId: z.json().default(""),
        questionType: z.enum(questionTypes).default("short_text"),
        title: z.json().default(""),
        description: z.json().default(""),
        required: z.enum(["no", "yes"]).default("no"),
        options: z.json().default(""),
        shuffle: z.enum(["no", "yes"]).default("no"),
        includeOther: z.enum(["no", "yes"]).default("no"),
        scaleLow: z.json().default("1"),
        scaleHigh: z.json().default("5"),
        scaleLowLabel: z.json().default(""),
        scaleHighLabel: z.json().default(""),
        ratingScaleLevel: z.json().default("5"),
        ratingIcon: z.enum(ratingIcons).default("STAR"),
        gridRows: z.json().default(""),
        gridColumns: z.json().default(""),
        includeYear: z.enum(["yes", "no"]).default("yes"),
        includeTime: z.enum(["no", "yes"]).default("no"),
        duration: z.enum(["no", "yes"]).default("no"),
        index: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "questionType",
          label: "Question type",
          options: [
            { value: "short_text", label: "Short answer" },
            { value: "paragraph", label: "Paragraph" },
            { value: "radio", label: "Multiple choice (radio)" },
            { value: "checkbox", label: "Checkboxes" },
            { value: "dropdown", label: "Dropdown" },
            { value: "scale", label: "Linear scale" },
            { value: "rating", label: "Rating (stars, hearts, thumbs)" },
            { value: "date", label: "Date" },
            { value: "time", label: "Time" },
            { value: "radio_grid", label: "Multiple-choice grid" },
            { value: "checkbox_grid", label: "Checkbox grid" },
          ],
        },
        {
          kind: "text",
          name: "title",
          label: "Question title",
          placeholder: "How did you hear about us?",
        },
        {
          kind: "text",
          name: "description",
          label: "Description (optional)",
          placeholder: "Optional helper text",
        },
        {
          kind: "select",
          name: "required",
          label: "Required",
          options: yesNoOptions,
        },
        {
          kind: "textarea",
          name: "options",
          label: "Options",
          rows: 4,
          placeholder: "Search engine\nFriend\nSocial media",
          help: "One option per line, or a JSON list of strings.",
          showWhen: { field: "questionType", equals: ["radio", "checkbox", "dropdown"] },
        },
        {
          kind: "select",
          name: "includeOther",
          label: "Include 'Other' option",
          options: yesNoOptions,
          showWhen: { field: "questionType", equals: ["radio", "checkbox"] },
        },
        {
          kind: "textarea",
          name: "gridRows",
          label: "Grid rows",
          rows: 3,
          placeholder: "Speed\nReliability\nSupport",
          help: "One row question per line, or a JSON list of strings.",
          showWhen: { field: "questionType", equals: ["radio_grid", "checkbox_grid"] },
        },
        {
          kind: "textarea",
          name: "gridColumns",
          label: "Grid columns",
          rows: 3,
          placeholder: "Poor\nOkay\nGreat",
          help: "One column choice per line, or a JSON list of strings.",
          showWhen: { field: "questionType", equals: ["radio_grid", "checkbox_grid"] },
        },
        {
          kind: "select",
          name: "shuffle",
          label: "Shuffle option or row order",
          options: yesNoOptions,
          showWhen: {
            field: "questionType",
            equals: ["radio", "checkbox", "dropdown", "radio_grid", "checkbox_grid"],
          },
        },
        {
          kind: "text",
          name: "scaleLow",
          label: "Scale starts at",
          placeholder: "1",
          help: "0 or 1.",
          showWhen: { field: "questionType", equals: ["scale"] },
        },
        {
          kind: "text",
          name: "scaleHigh",
          label: "Scale ends at",
          placeholder: "5",
          help: "From 2 to 10.",
          showWhen: { field: "questionType", equals: ["scale"] },
        },
        {
          kind: "text",
          name: "scaleLowLabel",
          label: "Low label (optional)",
          placeholder: "Poor",
          showWhen: { field: "questionType", equals: ["scale"] },
        },
        {
          kind: "text",
          name: "scaleHighLabel",
          label: "High label (optional)",
          placeholder: "Excellent",
          showWhen: { field: "questionType", equals: ["scale"] },
        },
        {
          kind: "text",
          name: "ratingScaleLevel",
          label: "Number of icons",
          placeholder: "5",
          help: "From 3 to 10.",
          showWhen: { field: "questionType", equals: ["rating"] },
        },
        {
          kind: "select",
          name: "ratingIcon",
          label: "Rating icon",
          options: [
            { value: "STAR", label: "Star" },
            { value: "HEART", label: "Heart" },
            { value: "THUMB_UP", label: "Thumbs up" },
          ],
          showWhen: { field: "questionType", equals: ["rating"] },
        },
        {
          kind: "select",
          name: "includeYear",
          label: "Include year",
          options: yesNoOptions,
          showWhen: { field: "questionType", equals: ["date"] },
        },
        {
          kind: "select",
          name: "includeTime",
          label: "Include time",
          options: yesNoOptions,
          showWhen: { field: "questionType", equals: ["date"] },
        },
        {
          kind: "select",
          name: "duration",
          label: "Ask for a duration",
          options: yesNoOptions,
          help: "No asks for a time of day. Yes asks for a length of time.",
          showWhen: { field: "questionType", equals: ["time"] },
        },
        {
          kind: "text",
          name: "index",
          label: "Position (optional)",
          placeholder: "Leave empty to add at the end",
          help: "Zero-based index where the question should be inserted.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (isBlank(config.title)) return "Enter a question title.";
        const type = String(config.questionType ?? "short_text");
        if (type in choiceQuestionTypes && isBlank(config.options)) {
          return "Add at least one option for this choice question.";
        }
        if (type === "radio_grid" || type === "checkbox_grid") {
          if (isBlank(config.gridRows)) return "Add at least one row for the grid.";
          if (isBlank(config.gridColumns)) return "Add at least one column for the grid.";
        }
        return null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const title = requiredText(config.title, "a question title");
        const description = textOf(config.description).trim();
        const item = itemPayloadOf({ ...config, title, description });

        let index: number;
        let revisionId: string | null = null;
        if (isBlank(config.index)) {
          const current = await fetchForm({ http, installed, signal }, formId, formsBodyScope);
          index = isRecord(current) ? listOf(current.items).length : 0;
          revisionId = isRecord(current) ? stringOf(current.revisionId) : null;
        } else {
          index = wholeNumberOf(config.index, "Position", { min: 0, max: 5000 });
        }

        const updated = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              includeFormInResponse: true,
              ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
              requests: [
                {
                  createItem: {
                    item,
                    location: { index },
                  },
                },
              ],
            },
          },
        });
        const form = isRecord(updated) && isRecord(updated.form) ? updated.form : null;
        if (form) return { output: formOf(form) };
        return {
          output: formOf(await fetchForm({ http, installed, signal }, formId, formsBodyScope)),
        };
      },
    },
    add_item: {
      label: "Add Content or Section",
      description: "Add a text block, section page break, image, or video to a Google Form.",
      keyPrefix: "forms_item",
      install: "account",
      docs: { result: "The updated form in the same shape as Get Form." },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({
        formId: z.json().default(""),
        itemType: z.enum(itemTypes).default("text"),
        title: z.json().default(""),
        description: z.json().default(""),
        sourceUri: z.json().default(""),
        youtubeUri: z.json().default(""),
        altText: z.json().default(""),
        index: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "itemType",
          label: "Item type",
          options: [
            { value: "text", label: "Title and description" },
            { value: "page_break", label: "Section (page break)" },
            { value: "image", label: "Image" },
            { value: "video", label: "YouTube video" },
          ],
        },
        { kind: "text", name: "title", label: "Title", placeholder: "Section title" },
        {
          kind: "textarea",
          name: "description",
          label: "Description or text (optional)",
          rows: 3,
        },
        {
          kind: "text",
          name: "sourceUri",
          label: "Image URL",
          placeholder: "https://example.com/banner.png",
          showWhen: { field: "itemType", equals: ["image"] },
        },
        {
          kind: "text",
          name: "altText",
          label: "Image alt text (optional)",
          showWhen: { field: "itemType", equals: ["image"] },
        },
        {
          kind: "text",
          name: "youtubeUri",
          label: "YouTube URL",
          placeholder: "https://www.youtube.com/watch?v=...",
          showWhen: { field: "itemType", equals: ["video"] },
        },
        {
          kind: "text",
          name: "index",
          label: "Position (optional)",
          placeholder: "Leave empty to add at the end",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (config.itemType === "image" && isBlank(config.sourceUri)) {
          return "Enter an image URL.";
        }
        if (config.itemType === "video" && isBlank(config.youtubeUri)) {
          return "Enter a YouTube URL.";
        }
        if (
          (config.itemType === "text" || config.itemType === "page_break") &&
          isBlank(config.title)
        ) {
          return "Enter a title.";
        }
        return null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const title = textOf(config.title).trim();
        const description = textOf(config.description).trim();
        const item: JsonRecord = {
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
        };
        if (config.itemType === "text") {
          item.textItem = {};
        } else if (config.itemType === "page_break") {
          item.pageBreakItem = {};
        } else if (config.itemType === "image") {
          const altText = textOf(config.altText).trim();
          item.imageItem = {
            image: {
              sourceUri: requiredText(config.sourceUri, "an image URL"),
              ...(altText ? { altText } : {}),
            },
          };
        } else {
          item.videoItem = {
            video: {
              youtubeUri: requiredText(config.youtubeUri, "a YouTube URL"),
            },
          };
        }

        let index: number;
        let revisionId: string | null = null;
        if (isBlank(config.index)) {
          const current = await fetchForm({ http, installed, signal }, formId, formsBodyScope);
          index = isRecord(current) ? listOf(current.items).length : 0;
          revisionId = isRecord(current) ? stringOf(current.revisionId) : null;
        } else {
          index = wholeNumberOf(config.index, "Position", { min: 0, max: 5000 });
        }

        const updated = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              includeFormInResponse: true,
              ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
              requests: [{ createItem: { item, location: { index } } }],
            },
          },
        });
        const form = isRecord(updated) && isRecord(updated.form) ? updated.form : null;
        if (form) return { output: formOf(form) };
        return {
          output: formOf(await fetchForm({ http, installed, signal }, formId, formsBodyScope)),
        };
      },
    },
    update_item: {
      label: "Update Item",
      description: "Update an existing question or item's title, description, or required flag.",
      keyPrefix: "forms_update_item",
      install: "account",
      docs: { result: "The updated form in the same shape as Get Form." },
      output: formOutput,
      sample: formsSamples.form,
      config: z.object({
        formId: z.json().default(""),
        by: z.enum(["index", "itemId"]).default("itemId"),
        index: z.json().default(""),
        itemId: z.json().default(""),
        title: z.json().default(""),
        description: z.json().default(""),
        required: z.enum(["keep", "yes", "no"]).default("keep"),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "by",
          label: "Identify item by",
          options: [
            { value: "itemId", label: "Item ID" },
            { value: "index", label: "Position index" },
          ],
        },
        {
          kind: "text",
          name: "itemId",
          label: "Item ID",
          placeholder: "1a2b3c4d",
          showWhen: { field: "by", equals: ["itemId"] },
        },
        {
          kind: "text",
          name: "index",
          label: "Index",
          placeholder: "0",
          showWhen: { field: "by", equals: ["index"] },
        },
        { kind: "text", name: "title", label: "New title (optional)" },
        { kind: "textarea", name: "description", label: "New description (optional)", rows: 2 },
        {
          kind: "select",
          name: "required",
          label: "Required",
          options: [
            { value: "keep", label: "Keep current setting" },
            { value: "yes", label: "Required" },
            { value: "no", label: "Optional" },
          ],
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (config.by === "index" && isBlank(config.index)) return "Enter an item index.";
        if (config.by !== "index" && isBlank(config.itemId)) return "Enter an item ID.";
        const noChange =
          isBlank(config.title) &&
          isBlank(config.description) &&
          (config.required ?? "keep") === "keep";
        return noChange ? "Change at least one field." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const { index, revisionId } = await resolveItemIndex(
          { http, installed, signal },
          formId,
          config.by,
          config.index,
          config.itemId,
        );
        const item: JsonRecord = {};
        const masks: string[] = [];
        const title = textOf(config.title).trim();
        const description = textOf(config.description).trim();
        if (title) {
          item.title = title;
          masks.push("title");
        }
        if (description) {
          item.description = description;
          masks.push("description");
        }
        if (config.required !== "keep") {
          item.questionItem = { question: { required: config.required === "yes" } };
          masks.push("questionItem.question.required");
        }
        if (masks.length === 0) throw new Error("Change at least one field.");

        const updated = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              includeFormInResponse: true,
              ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
              requests: [
                {
                  updateItem: {
                    item,
                    location: { index },
                    updateMask: masks.join(","),
                  },
                },
              ],
            },
          },
        });
        const form = isRecord(updated) && isRecord(updated.form) ? updated.form : null;
        if (form) return { output: formOf(form) };
        return {
          output: formOf(await fetchForm({ http, installed, signal }, formId, formsBodyScope)),
        };
      },
    },
    move_item: {
      label: "Move Item",
      description: "Move a question or item to a new position in a Google Form.",
      keyPrefix: "forms_move_item",
      install: "account",
      docs: { result: "{ formId, fromIndex, toIndex, form }." },
      output: movedItemOutput,
      sample: formsSamples.move_item,
      config: z.object({
        formId: z.json().default(""),
        by: z.enum(["index", "itemId"]).default("index"),
        index: z.json().default(""),
        itemId: z.json().default(""),
        toIndex: z.json().default("0"),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "by",
          label: "Identify item by",
          options: [
            { value: "index", label: "Current position index" },
            { value: "itemId", label: "Item ID" },
          ],
        },
        {
          kind: "text",
          name: "index",
          label: "Current index",
          placeholder: "2",
          showWhen: { field: "by", equals: ["index"] },
        },
        {
          kind: "text",
          name: "itemId",
          label: "Item ID",
          placeholder: "1a2b3c4d",
          showWhen: { field: "by", equals: ["itemId"] },
        },
        {
          kind: "text",
          name: "toIndex",
          label: "New index",
          placeholder: "0",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (config.by === "itemId" && isBlank(config.itemId)) return "Enter an item ID.";
        if (config.by !== "itemId" && isBlank(config.index)) return "Enter the current index.";
        return isBlank(config.toIndex) ? "Enter the new index." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const { index: fromIndex, revisionId } = await resolveItemIndex(
          { http, installed, signal },
          formId,
          config.by,
          config.index,
          config.itemId,
        );
        const toIndex = wholeNumberOf(config.toIndex, "New index", { min: 0, max: 5000 });
        const updated = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              includeFormInResponse: true,
              ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
              requests: [
                {
                  moveItem: {
                    originalLocation: { index: fromIndex },
                    newLocation: { index: toIndex },
                  },
                },
              ],
            },
          },
        });
        const form = isRecord(updated) && isRecord(updated.form) ? formOf(updated.form) : null;
        return { output: { formId, fromIndex, toIndex, form } };
      },
    },
    delete_item: {
      label: "Delete Item",
      description: "Remove a question or item from a Google Form by index or item ID.",
      keyPrefix: "forms_delete_item",
      install: "account",
      docs: {
        result: "{ formId, index, deleted }.",
      },
      output: deletedItemOutput,
      sample: formsSamples.delete_item,
      config: z.object({
        formId: z.json().default(""),
        by: z.enum(["index", "itemId"]).default("index"),
        index: z.json().default(""),
        itemId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "by",
          label: "Identify item by",
          options: [
            { value: "index", label: "Position index" },
            { value: "itemId", label: "Item ID" },
          ],
        },
        {
          kind: "text",
          name: "index",
          label: "Index",
          placeholder: "0",
          help: "Zero-based position of the item to delete.",
          showWhen: { field: "by", equals: ["index"] },
        },
        {
          kind: "text",
          name: "itemId",
          label: "Item ID",
          placeholder: "1a2b3c4d",
          help: "The itemId returned by Get Form.",
          showWhen: { field: "by", equals: ["itemId"] },
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (config.by === "itemId") return isBlank(config.itemId) ? "Enter an item ID." : null;
        return isBlank(config.index) ? "Enter an item index." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const { index, revisionId } = await resolveItemIndex(
          { http, installed, signal },
          formId,
          config.by,
          config.index,
          config.itemId,
        );

        await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
              requests: [{ deleteItem: { location: { index } } }],
            },
          },
        });
        return { output: { formId, index, deleted: true } };
      },
    },
    batch_update: {
      label: "Batch Update Form",
      description: "Apply a JSON list of Google Forms batchUpdate requests.",
      keyPrefix: "forms_batch",
      install: "account",
      docs: {
        result: "{ formId, replies, writeControl, form }.",
      },
      output: batchUpdateOutput,
      config: z.object({
        formId: z.json().default(""),
        requests: z.json().default(""),
        requiredRevisionId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "code",
          language: "json",
          name: "requests",
          label: "Requests",
          placeholder:
            '[{ "updateFormInfo": { "info": { "title": "New Title" }, "updateMask": "title" } }]',
          help: "A JSON list of Google Forms batchUpdate Request objects.",
        },
        {
          kind: "text",
          name: "requiredRevisionId",
          label: "Required revision ID (optional)",
          placeholder: "00000005",
          help: "Optional optimistic lock. Fails if the form changed since this revision.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        return isBlank(config.requests) ? "Enter a JSON list of requests." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const requests = jsonListOf(config.requests, "Requests");
        const requiredRevisionId = textOf(config.requiredRevisionId).trim();
        const body = await callForms({
          http,
          installed,
          signal,
          scope: formsBodyScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}:batchUpdate`,
            json: {
              includeFormInResponse: true,
              requests,
              ...(requiredRevisionId ? { writeControl: { requiredRevisionId } } : {}),
            },
          },
        });
        const record = isRecord(body) ? body : {};
        return {
          output: {
            formId,
            replies: listOf(record.replies),
            writeControl: isRecord(record.writeControl) ? record.writeControl : null,
            form: isRecord(record.form) ? formOf(record.form) : null,
          },
        };
      },
    },
    get_response: {
      label: "Get Response",
      description: "Read one Google Form response with question titles mapped.",
      keyPrefix: "forms_response",
      install: "account",
      docs: {
        result:
          "{ id, formId, createTime, submittedAt, respondentEmail, totalScore, answers, byTitle, byQuestionId, raw }. File upload answers give Drive fileIds; use the Google Drive plugin to download them.",
      },
      output: responseOutput,
      sample: formsSamples.response,
      config: z.object({
        formId: z.json().default(""),
        responseId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "responseId",
          label: "Response ID",
          placeholder: "ACYDBNh...",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        return isBlank(config.responseId) ? "Enter a response ID." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const responseId = idOf(config.responseId, "response ID");
        const [body, questions] = await Promise.all([
          callForms({
            http,
            installed,
            signal,
            scope: formsResponsesScope,
            request: {
              path: `/${encodeURIComponent(formId)}/responses/${encodeURIComponent(responseId)}`,
            },
          }),
          tryQuestionMap({ http, installed, signal }, formId),
        ]);
        return { output: responseOf(body, questions, { formId, includeRaw: true }) };
      },
    },
    list_responses: {
      label: "List Responses",
      description:
        "Read responses submitted to a Google Form, optionally filtered by submission time.",
      keyPrefix: "forms_responses",
      install: "account",
      docs: {
        result:
          "{ count, hasMore, items }. Each item has the same shape as Get Response (without raw). File upload answers give Drive fileIds; use the Google Drive plugin to download them.",
      },
      output: responsesOutput,
      sample: formsSamples.responses,
      config: z.object({
        formId: z.json().default(""),
        since: z.json().default(""),
        limit: z.json().default(String(defaultResponsesLimit)),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "since",
          label: "Submitted at or after (optional)",
          placeholder: "2026-01-15T00:00:00Z",
          help: "Optional. A date or time such as 2026-01-15T09:30:00Z, read as UTC without a time zone. Only responses submitted at or after it are returned.",
        },
        limitField,
      ],
      validate: requireForm,
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxResponsesLimit,
          fallback: defaultResponsesLimit,
        });
        const since = rfc3339Of(config.since, "Submitted at or after");
        const filter = since ? `timestamp >= ${since}` : undefined;

        async function fetchAllPages() {
          const collected: JsonValue[] = [];
          let pageToken: string | undefined;
          let hasMore = false;

          while (collected.length < limit) {
            const remaining = limit - collected.length;
            const pageSize = Math.min(remaining, maxPageSize);
            const query: Record<string, string> = { pageSize: String(pageSize) };
            if (filter) query.filter = filter;
            if (pageToken) query.pageToken = pageToken;

            const body = await callForms({
              http,
              installed,
              signal,
              scope: formsResponsesScope,
              request: {
                path: `/${encodeURIComponent(formId)}/responses`,
                query,
              },
            });
            const record = isRecord(body) ? body : {};
            const pageItems = listOf(record.responses);
            collected.push(...pageItems);
            const nextToken = stringOf(record.nextPageToken);
            if (!nextToken || pageItems.length === 0) {
              hasMore = false;
              break;
            }
            if (collected.length >= limit) {
              hasMore = true;
              break;
            }
            pageToken = nextToken;
          }

          return { collected, hasMore };
        }

        const [{ collected, hasMore }, questions] = await Promise.all([
          fetchAllPages(),
          tryQuestionMap({ http, installed, signal }, formId),
        ]);

        const items = collected
          .slice(0, limit)
          .map((item) => responseOf(item, questions, { formId, includeRaw: false }));
        return { output: { count: items.length, hasMore, items } };
      },
    },
    create_watch: {
      label: "Create Watch",
      description: "Create a 7-day Google Cloud Pub/Sub watch on a Google Form.",
      keyPrefix: "forms_watch",
      install: "account",
      docs: {
        result: "{ id, formId, topicName, eventType, createTime, expireTime, state, errorType }.",
      },
      output: watchOutput,
      sample: formsSamples.watch,
      config: z.object({
        formId: z.json().default(""),
        topicName: z.json().default(""),
        eventType: z.enum(watchEventTypes).default("RESPONSES"),
        watchId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "topicName",
          label: "Pub/Sub topic",
          placeholder: "projects/my-project/topics/forms-events",
          help: "Grant Pub/Sub Publisher to forms-notifications@system.gserviceaccount.com on this topic.",
        },
        {
          kind: "select",
          name: "eventType",
          label: "Event type",
          options: [
            { value: "RESPONSES", label: "Responses" },
            { value: "SCHEMA", label: "Schema changes" },
          ],
        },
        {
          kind: "text",
          name: "watchId",
          label: "Watch ID (optional)",
          placeholder: "Leave empty to let Google generate one",
          help: "Optional. 4 to 63 lowercase letters, numbers, or hyphens.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        return isBlank(config.topicName) ? "Enter a Pub/Sub topic name." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const topicName = topicNameOf(config.topicName);
        const watchId = customWatchIdOf(config.watchId);
        const scope = config.eventType === "SCHEMA" ? formsBodyScope : formsResponsesScope;
        const body = await callForms({
          http,
          installed,
          signal,
          scope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}/watches`,
            json: {
              watch: {
                target: { topic: { topicName } },
                eventType: config.eventType,
              },
              ...(watchId ? { watchId } : {}),
            },
          },
        });
        return { output: watchOf(body, formId) };
      },
    },
    list_watches: {
      label: "List Watches",
      description: "List the active Pub/Sub watches on a Google Form.",
      keyPrefix: "forms_watches",
      install: "account",
      docs: {
        result: "{ count, items }. Each item has the same shape as Create Watch.",
      },
      output: watchesOutput,
      sample: formsSamples.watches,
      config: z.object({ formId: z.json().default("") }),
      fields: [formField],
      validate: requireForm,
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const body = await callForms({
          http,
          installed,
          signal,
          scope: formsResponsesScope,
          request: { path: `/${encodeURIComponent(formId)}/watches` },
        });
        const items = listOf(isRecord(body) ? body.watches : null).map((item) =>
          watchOf(item, formId),
        );
        return { output: { count: items.length, items } };
      },
    },
    renew_watch: {
      label: "Renew Watch",
      description: "Extend a Google Form watch for another 7 days.",
      keyPrefix: "forms_renew_watch",
      install: "account",
      docs: {
        result: "The renewed watch in the same shape as Create Watch.",
      },
      output: watchOutput,
      sample: formsSamples.watch,
      config: z.object({
        formId: z.json().default(""),
        watchId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "watchId",
          label: "Watch ID",
          placeholder: "watch_123",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        return isBlank(config.watchId) ? "Enter a watch ID." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const watchId = idOf(config.watchId, "watch ID");
        const body = await callForms({
          http,
          installed,
          signal,
          scope: formsResponsesScope,
          request: {
            method: "POST",
            path: `/${encodeURIComponent(formId)}/watches/${encodeURIComponent(watchId)}:renew`,
            json: {},
          },
        });
        return { output: watchOf(body, formId) };
      },
    },
    delete_watch: {
      label: "Delete Watch",
      description: "Delete a Pub/Sub watch from a Google Form.",
      keyPrefix: "forms_delete_watch",
      install: "account",
      docs: {
        result: "{ formId, watchId, deleted }.",
      },
      output: deletedWatchOutput,
      sample: formsSamples.deleted_watch,
      config: z.object({
        formId: z.json().default(""),
        watchId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "watchId",
          label: "Watch ID",
          placeholder: "watch_123",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        return isBlank(config.watchId) ? "Enter a watch ID." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const formId = formIdOf(config.formId);
        const watchId = idOf(config.watchId, "watch ID");
        await callForms({
          http,
          installed,
          signal,
          scope: formsResponsesScope,
          request: {
            method: "DELETE",
            path: `/${encodeURIComponent(formId)}/watches/${encodeURIComponent(watchId)}`,
          },
        });
        return { output: { formId, watchId, deleted: true } };
      },
    },
  },
});
