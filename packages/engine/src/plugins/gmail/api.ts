import { callGoogle } from "../google/api.ts";
import type { GoogleCall, GoogleRequest, GoogleService } from "../google/api.ts";

export type GmailRequest = GoogleRequest;

export type GmailCall = Omit<GoogleCall, "service">;

const gmailService: GoogleService = {
  name: "Gmail",
  apiName: "Gmail API",
  baseUrl: "https://gmail.googleapis.com/gmail/v1/users/me",
  notFound: "that message, draft or label",
};

export function callGmail(call: GmailCall) {
  return callGoogle({ ...call, service: gmailService });
}
