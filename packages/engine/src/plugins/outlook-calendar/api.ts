import type { InstallValues, PluginHttp } from "../contract.ts";
import { callOutlook } from "../outlook/api.ts";
import type { OutlookCall, OutlookService, SaveInstalled } from "../outlook/api.ts";

export type CalendarCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  saveInstalled?: SaveInstalled;
  signal?: AbortSignal;
};

export const readScope = "Calendars.Read";
export const writeScope = "Calendars.ReadWrite";

const calendarService: OutlookService = {
  notFound: "Outlook could not find that event or calendar.",
  invalidId: "That is not a valid Outlook event or calendar ID.",
};

export function callCalendar(call: Omit<OutlookCall, "service">) {
  return callOutlook({ ...call, service: calendarService });
}
