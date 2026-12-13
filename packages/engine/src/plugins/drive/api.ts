import { callGoogle, downloadGoogle, downloadGoogleFile, requestGoogle } from "../google/api.ts";
import type { GoogleCall, GoogleService } from "../google/api.ts";

export type DriveCall = Omit<GoogleCall, "service">;

export const driveBase = "https://www.googleapis.com/drive/v3";
export const driveUploadBase = "https://www.googleapis.com/upload/drive/v3";

const reasons: [RegExp, string][] = [
  [/storageQuotaExceeded/, "The Google Drive storage is full."],
  [
    /insufficientFilePermissions|insufficientPermissions|forbidden/,
    "This Google account does not have permission to do that with this file.",
  ],
  [/exportSizeLimitExceeded/, "Google can only export files up to 10 MB."],
  [
    /downloadQuotaExceeded/,
    "Google blocked this download because the file hit its download quota.",
  ],
  [
    /cannotDownloadFile|fileNotDownloadable/,
    "The owner of this file does not allow it to be downloaded.",
  ],
  [/cannotDownloadAbusiveFile/, "Google flagged this file and does not allow it to be downloaded."],
];

const driveService: GoogleService = {
  name: "Google Drive",
  apiName: "Google Drive API",
  baseUrl: driveBase,
  notFound: "that file or folder",
  explain: ({ text }) => reasons.find(([pattern]) => pattern.test(text))?.[1] ?? null,
};

export function callDrive(call: DriveCall) {
  return callGoogle({ ...call, service: driveService });
}

export function downloadDrive(call: DriveCall) {
  return downloadGoogle({ ...call, service: driveService });
}

export function requestDrive(call: DriveCall) {
  return requestGoogle({ ...call, service: driveService });
}

export function downloadDriveFile(call: DriveCall, described: { name: string; mimeType: string }) {
  return downloadGoogleFile({ ...call, service: driveService }, described);
}
