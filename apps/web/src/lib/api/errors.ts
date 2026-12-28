import { isNotFound } from "@tanstack/react-router";
import type { z } from "zod";

import { isRunLimitError } from "~/lib/billing/limits";

export const apiErrorCodes = [
  "invalid_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "unprocessable",
  "run_limit_reached",
  "internal_error",
] as const;

export type ApiErrorCode = (typeof apiErrorCodes)[number];

type ApiErrorDetails = { path: string; message: string }[];

type ApiErrorExtras = { details?: ApiErrorDetails; headers?: Record<string, string> };

type ApiError = Error & { status: number; code: ApiErrorCode } & ApiErrorExtras;

const apiErrorName = "ApiError";

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  extras: ApiErrorExtras = {},
) {
  return Object.assign(new Error(message), { name: apiErrorName, status, code, ...extras });
}

function isApiError(error: unknown): error is ApiError {
  return error instanceof Error && error.name === apiErrorName;
}

export function invalidInput(where: string, error: z.ZodError) {
  return apiError(400, "invalid_request", `The ${where} is not valid.`, {
    details: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  });
}

function errorBody(code: ApiErrorCode, message: string, details?: ApiErrorDetails) {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

export function errorResponse(error: unknown) {
  if (isApiError(error)) {
    return Response.json(errorBody(error.code, error.message, error.details), {
      status: error.status,
      headers: error.headers,
    });
  }
  if (isNotFound(error)) {
    return Response.json(
      errorBody("not_found", "Not found. Check the id, and that this key can use its project."),
      { status: 404 },
    );
  }
  if (isRunLimitError(error)) {
    return Response.json(errorBody("run_limit_reached", error.message), { status: 402 });
  }
  // The services throw a plain Error for a rule the caller broke. Anything else is a fault here.
  if (error instanceof Error && error.constructor === Error) {
    return Response.json(errorBody("unprocessable", error.message), { status: 422 });
  }
  console.error("API request failed", error);
  return Response.json(
    errorBody("internal_error", "Something went wrong on our side. Try again in a moment."),
    { status: 500 },
  );
}
