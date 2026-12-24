import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { listOf, numberOf, stringOf } from "./input.ts";

export type FormQuestionInfo = {
  itemId: string | null;
  questionId: string | null;
  title: string | null;
  description: string | null;
  type: string;
  required: boolean;
  options: string[];
};

const choiceTypeLabels: Record<string, string> = {
  RADIO: "radio",
  CHECKBOX: "checkbox",
  DROP_DOWN: "dropdown",
};

function questionTypeOf(question: JsonRecord) {
  if (isRecord(question.textQuestion)) {
    return question.textQuestion.paragraph === true ? "paragraph" : "short_text";
  }
  if (isRecord(question.choiceQuestion)) {
    const raw = stringOf(question.choiceQuestion.type) ?? "";
    return choiceTypeLabels[raw] ?? "choice";
  }
  if (isRecord(question.scaleQuestion)) return "scale";
  if (isRecord(question.ratingQuestion)) return "rating";
  if (isRecord(question.dateQuestion)) return "date";
  if (isRecord(question.timeQuestion)) return "time";
  if (isRecord(question.fileUploadQuestion)) return "file_upload";
  if (isRecord(question.rowQuestion)) return "grid_row";
  return "unknown";
}

function questionOptionsOf(question: JsonRecord) {
  const choice = isRecord(question.choiceQuestion) ? question.choiceQuestion : null;
  if (!choice) return [];
  return listOf(choice.options)
    .map((opt) => (isRecord(opt) ? stringOf(opt.value) : null))
    .filter((value): value is string => value !== null);
}

function itemKindOf(item: JsonRecord) {
  if (isRecord(item.questionItem)) return "question";
  if (isRecord(item.questionGroupItem)) return "question_group";
  if (isRecord(item.pageBreakItem)) return "page_break";
  if (isRecord(item.textItem)) return "text";
  if (isRecord(item.imageItem)) return "image";
  if (isRecord(item.videoItem)) return "video";
  return "unknown";
}

export function questionsOf(form: JsonValue): FormQuestionInfo[] {
  if (!isRecord(form)) return [];
  const questions: FormQuestionInfo[] = [];
  for (const item of listOf(form.items)) {
    if (!isRecord(item)) continue;
    const itemId = stringOf(item.itemId);
    const title = stringOf(item.title);
    const description = stringOf(item.description);
    if (isRecord(item.questionItem) && isRecord(item.questionItem.question)) {
      const question = item.questionItem.question;
      questions.push({
        itemId,
        questionId: stringOf(question.questionId),
        title,
        description,
        type: questionTypeOf(question),
        required: question.required === true,
        options: questionOptionsOf(question),
      });
    } else if (isRecord(item.questionGroupItem)) {
      const grid = isRecord(item.questionGroupItem.grid) ? item.questionGroupItem.grid : null;
      const gridColumns = grid && isRecord(grid.columns) ? grid.columns : null;
      const gridColumnType = gridColumns ? stringOf(gridColumns.type) : null;
      const columns = gridColumns
        ? listOf(gridColumns.options)
            .map((opt) => (isRecord(opt) ? stringOf(opt.value) : null))
            .filter((value): value is string => value !== null)
        : [];
      for (const row of listOf(item.questionGroupItem.questions)) {
        if (!isRecord(row)) continue;
        const rowTitle =
          isRecord(row.rowQuestion) && stringOf(row.rowQuestion.title)
            ? stringOf(row.rowQuestion.title)
            : title;
        const fullTitle =
          title && rowTitle && rowTitle !== title ? `${title} — ${rowTitle}` : rowTitle;
        const rowType =
          gridColumnType === "CHECKBOX"
            ? "checkbox_grid_row"
            : gridColumnType === "RADIO"
              ? "radio_grid_row"
              : questionTypeOf(row);
        questions.push({
          itemId,
          questionId: stringOf(row.questionId),
          title: fullTitle,
          description,
          type: rowType,
          required: row.required === true,
          options: columns.length > 0 ? columns : questionOptionsOf(row),
        });
      }
    }
  }
  return questions;
}

export function questionMapOf(form: JsonValue) {
  const map = new Map<string, FormQuestionInfo>();
  for (const question of questionsOf(form)) {
    if (question.questionId) map.set(question.questionId, question);
  }
  return map;
}

export function itemsOf(form: JsonValue) {
  if (!isRecord(form)) return [];
  return listOf(form.items)
    .filter(isRecord)
    .map((item, index) => {
      const kind = itemKindOf(item);
      const question =
        isRecord(item.questionItem) && isRecord(item.questionItem.question)
          ? item.questionItem.question
          : null;
      return {
        index,
        itemId: stringOf(item.itemId),
        title: stringOf(item.title),
        description: stringOf(item.description),
        kind,
        questionId: question ? stringOf(question.questionId) : null,
        questionType: question ? questionTypeOf(question) : null,
        required: question ? question.required === true : null,
        options: question ? questionOptionsOf(question) : [],
      };
    });
}

export function formOf(form: JsonValue, warning: string | null = null): JsonRecord {
  if (!isRecord(form)) throw new Error("Google Forms did not return a form.");
  const formId = stringOf(form.formId);
  const info = isRecord(form.info) ? form.info : null;
  const settings = isRecord(form.settings) ? form.settings : null;
  const quizSettings = settings && isRecord(settings.quizSettings) ? settings.quizSettings : null;
  const publishSettings = isRecord(form.publishSettings) ? form.publishSettings : null;
  const publishState =
    publishSettings && isRecord(publishSettings.publishState) ? publishSettings.publishState : null;

  return {
    id: formId,
    title: stringOf(info?.title),
    documentTitle: stringOf(info?.documentTitle),
    description: stringOf(info?.description),
    responderUrl: stringOf(form.responderUri),
    editUrl: formId ? `https://docs.google.com/forms/d/${formId}/edit` : null,
    linkedSheetId: stringOf(form.linkedSheetId),
    revisionId: stringOf(form.revisionId),
    isQuiz: quizSettings ? quizSettings.isQuiz === true : false,
    emailCollectionType: stringOf(settings?.emailCollectionType),
    isPublished: typeof publishState?.isPublished === "boolean" ? publishState.isPublished : null,
    isAcceptingResponses:
      typeof publishState?.isAcceptingResponses === "boolean"
        ? publishState.isAcceptingResponses
        : null,
    items: itemsOf(form),
    questions: questionsOf(form),
    ...(warning ? { warning } : {}),
    form,
  };
}

export function responseOf(
  response: JsonValue,
  questions: Map<string, FormQuestionInfo>,
  options: { formId?: string; includeRaw?: boolean } = {},
): JsonRecord {
  if (!isRecord(response)) throw new Error("Google Forms did not return a response.");
  const rawAnswers = isRecord(response.answers) ? response.answers : {};
  const byTitle: JsonRecord = {};
  const byQuestionId: JsonRecord = {};
  const answers: JsonValue[] = [];

  for (const [key, entry] of Object.entries(rawAnswers)) {
    if (!isRecord(entry)) continue;
    const questionId = stringOf(entry.questionId) ?? key;
    const question = questions.get(questionId);
    const title = question?.title ?? null;
    const type = question?.type ?? "unknown";

    const textAnswers = isRecord(entry.textAnswers) ? entry.textAnswers : null;
    const values = listOf(textAnswers?.answers)
      .map((item) => (isRecord(item) ? stringOf(item.value) : null))
      .filter((item): item is string => item !== null);

    const fileAnswers = isRecord(entry.fileUploadAnswers) ? entry.fileUploadAnswers : null;
    const files = listOf(fileAnswers?.answers)
      .filter(isRecord)
      .map((file) => ({
        fileId: stringOf(file.fileId),
        fileName: stringOf(file.fileName),
        mimeType: stringOf(file.mimeType),
      }));

    const grade = isRecord(entry.grade)
      ? {
          score: numberOf(entry.grade.score),
          correct: typeof entry.grade.correct === "boolean" ? entry.grade.correct : null,
          feedback:
            isRecord(entry.grade.feedback) && stringOf(entry.grade.feedback.text)
              ? stringOf(entry.grade.feedback.text)
              : null,
        }
      : null;

    let value: JsonValue;
    if (files.length > 0) {
      value = files;
    } else if (type === "checkbox" || type === "checkbox_grid_row" || values.length > 1) {
      value = values;
    } else {
      value = values[0] ?? null;
    }

    byQuestionId[questionId] = value;
    if (title && !Object.hasOwn(byTitle, title)) byTitle[title] = value;

    answers.push({
      questionId,
      title,
      type,
      value,
      values,
      files,
      grade,
    });
  }

  return {
    id: stringOf(response.responseId),
    formId: stringOf(response.formId) ?? options.formId ?? null,
    createTime: stringOf(response.createTime),
    submittedAt: stringOf(response.lastSubmittedTime),
    respondentEmail: stringOf(response.respondentEmail),
    totalScore: numberOf(response.totalScore),
    answers,
    byTitle,
    byQuestionId,
    ...(options.includeRaw === false ? {} : { raw: response }),
  };
}

export function watchOf(watch: JsonValue, formId?: string): JsonRecord {
  if (!isRecord(watch)) throw new Error("Google Forms did not return a watch.");
  const target = isRecord(watch.target) ? watch.target : null;
  const topic = target && isRecord(target.topic) ? target.topic : null;
  return {
    id: stringOf(watch.id),
    formId: formId ?? null,
    topicName: stringOf(topic?.topicName),
    eventType: stringOf(watch.eventType),
    createTime: stringOf(watch.createTime),
    expireTime: stringOf(watch.expireTime),
    state: stringOf(watch.state),
    errorType: stringOf(watch.errorType),
  };
}
