import { createServerFn } from "@tanstack/react-start";

import { formPageOf, submitForm } from "~/lib/runner/form";
import { resumeFormPageOf, submitResumeForm } from "~/lib/runner/resume";

import { formTokenInput, submitFormInput } from "./schemas";

export const getFormPage = createServerFn({ method: "GET" })
  .validator(formTokenInput)
  .handler(async ({ data }) => formPageOf(data.token, "live"));

export const getTestFormPage = createServerFn({ method: "GET" })
  .validator(formTokenInput)
  .handler(async ({ data }) => formPageOf(data.token, "test"));

export const submitFormPage = createServerFn({ method: "POST" })
  .validator(submitFormInput)
  .handler(async ({ data }) => submitForm(data.token, "live", data.values));

export const submitTestFormPage = createServerFn({ method: "POST" })
  .validator(submitFormInput)
  .handler(async ({ data }) => submitForm(data.token, "test", data.values));

export const getResumeFormPage = createServerFn({ method: "GET" })
  .validator(formTokenInput)
  .handler(async ({ data }) => resumeFormPageOf(data.token));

export const submitResumeFormPage = createServerFn({ method: "POST" })
  .validator(submitFormInput)
  .handler(async ({ data }) => submitResumeForm(data.token, data.values));
