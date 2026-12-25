import { callGoogle } from "../google/api.ts";
import type { GoogleCall, GoogleFailure, GoogleRequest, GoogleService } from "../google/api.ts";

export type CalendarCall = Omit<GoogleCall, "service" | "request">;

export const calendarBase = "https://www.googleapis.com/calendar/v3";

const reasons: [RegExp, (failure: GoogleFailure) => string][] = [
  [
    /calendarUsageLimitsExceeded|quotaExceeded|dailyLimitExceeded/,
    () => "Google Calendar usage limit reached. Try again in a moment.",
  ],
  [/timeRangeEmpty/, () => "The end time must be after the start time."],
];

const calendarService: GoogleService = {
  name: "Google Calendar",
  apiName: "Google Calendar API",
  baseUrl: calendarBase,
  notFound: "that calendar or event",
  explain: (failure) => {
    if (failure.status === 401) return null;
    if (failure.status === 412) {
      return "The event was changed by someone else while it was being updated. Try again.";
    }
    if (failure.status === 410) {
      return failure.detail
        ? `Google Calendar no longer has that resource: ${failure.detail}`
        : "Google Calendar no longer has that calendar or event.";
    }
    if (failure.status === 403 && /insufficientPermissions/i.test(failure.text)) {
      return `This connection was not given permission to do this. Reconnect the plugin and include the ${failure.scope} scope.`;
    }
    if (failure.status === 403 && /forbidden|requiredAccessLevel/i.test(failure.text)) {
      return "This Google account does not have permission to do that on this calendar.";
    }
    return reasons.find(([pattern]) => pattern.test(failure.text))?.[1](failure) ?? null;
  },
};

export function callCalendar(call: CalendarCall & { request: GoogleRequest }) {
  return callGoogle({ ...call, service: calendarService });
}
