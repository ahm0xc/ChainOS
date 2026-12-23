import type { EmailMessage } from "../client";
import { emailLayout } from "./layout";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function templateReviewEmail(input: {
  templateName: string;
  version: number;
  status: "approved" | "rejected";
  reviewNote: string | null;
}): EmailMessage {
  if (input.status === "approved") {
    const text = `${input.templateName} version ${input.version} is now listed in the template directory.`;
    return {
      subject: `${input.templateName} is listed in the template directory`,
      text,
      html: emailLayout(`<p>${escapeHtml(text)}</p>`),
    };
  }

  const reason = input.reviewNote?.trim() || "The reviewer did not leave a note.";
  const next =
    "You can fix it, publish the workflow, update the template, and it will be reviewed again.";
  const text = `${input.templateName} version ${input.version} was not approved.\n\nReason: ${reason}\n\n${next}`;
  return {
    subject: `${input.templateName} version ${input.version} was not approved`,
    text,
    html: emailLayout(
      `<p>${escapeHtml(input.templateName)} version ${input.version} was not approved.</p><p>Reason: ${escapeHtml(reason)}</p><p>${escapeHtml(next)}</p>`,
    ),
  };
}
