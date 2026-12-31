import type { EmailMessage } from "../client";
import { escapeHtml } from "./escape-html";
import { emailLayout } from "./layout";

const maxNameLength = 80;
const maxErrorLength = 2000;
const maxErrorLines = 30;
const maxSummaryItems = 20;

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function formatElapsed(ms: number) {
  const safe = Math.max(0, ms);
  if (safe < minuteMs) return "less than a minute";
  if (safe < hourMs) return plural(Math.floor(safe / minuteMs), "minute");
  if (safe < 2 * dayMs) return plural(Math.floor(safe / hourMs), "hour");
  return plural(Math.floor(safe / dayMs), "day");
}

function shorten(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function displayName(name: string) {
  return shorten(name.replace(/\s+/g, " ").trim() || "Untitled workflow", maxNameLength);
}

function displayError(error: string) {
  const trimmed = error.trim() || "No error message was recorded.";
  const lines = trimmed.split(/\r?\n/);
  let shortened = lines.slice(0, maxErrorLines).join("\n");
  if (shortened.length > maxErrorLength) shortened = shortened.slice(0, maxErrorLength).trimEnd();
  if (shortened === trimmed) return trimmed;
  return `${shortened}\n… (shortened, open the run for the full error)`;
}

function settingsLine(settingsUrl: string) {
  return `You can turn off these emails in settings: ${settingsUrl}`;
}

function link(url: string, label: string) {
  return `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
}

function paragraph(text: string) {
  return `<p>${escapeHtml(text)}</p>`;
}

function errorBlock(error: string) {
  return `<pre style="white-space:pre-wrap;word-break:break-word;background:#f4f4f5;padding:12px;border-radius:7px;font-size:13px">${escapeHtml(error)}</pre>`;
}

function settingsFooter(settingsUrl: string) {
  return `<p style="color:#666">You can turn off these emails in ${link(settingsUrl, "settings")}.</p>`;
}

function joinText(parts: string[]) {
  return parts.join("\n\n");
}

export function runFailedEmail({
  workflowName,
  errorMessage,
  runUrl,
  settingsUrl,
}: {
  workflowName: string;
  errorMessage: string;
  runUrl: string;
  settingsUrl: string;
}): EmailMessage {
  const name = displayName(workflowName);
  const error = displayError(errorMessage);
  const intro = `Your workflow ${name} failed.`;
  const next =
    "If it keeps failing, you will not get an email for every failed run. A reminder follows if the problem continues.";
  return {
    subject: `Workflow failed: ${name}`,
    text: joinText([
      intro,
      `Error:\n${error}`,
      `See the run: ${runUrl}`,
      next,
      settingsLine(settingsUrl),
    ]),
    html: emailLayout(
      [
        paragraph(intro),
        "<p>Error:</p>",
        errorBlock(error),
        `<p>${link(runUrl, "See the run")}</p>`,
        paragraph(next),
        settingsFooter(settingsUrl),
      ].join(""),
    ),
  };
}

export function stillFailingEmail({
  workflowName,
  errorMessage,
  runUrl,
  failingForMs,
  failures,
  final,
  settingsUrl,
}: {
  workflowName: string;
  errorMessage: string;
  runUrl: string;
  failingForMs: number;
  failures: number;
  final: boolean;
  settingsUrl: string;
}): EmailMessage {
  const name = displayName(workflowName);
  const error = displayError(errorMessage);
  const intro = `Your workflow ${name} has been failing for ${formatElapsed(failingForMs)}. There ${failures === 1 ? "was" : "were"} ${plural(failures, "failed run")} since the last email.`;
  const last = final
    ? "This is the last reminder for this problem. You will get emails again after the workflow succeeds and then fails again."
    : null;
  return {
    subject: final ? `Last reminder: ${name} is still failing` : `${name} is still failing`,
    text: joinText([
      intro,
      `Latest error:\n${error}`,
      `See the latest failed run: ${runUrl}`,
      ...(last ? [last] : []),
      settingsLine(settingsUrl),
    ]),
    html: emailLayout(
      [
        paragraph(intro),
        "<p>Latest error:</p>",
        errorBlock(error),
        `<p>${link(runUrl, "See the latest failed run")}</p>`,
        last ? paragraph(last) : "",
        settingsFooter(settingsUrl),
      ].join(""),
    ),
  };
}

export function recoveredEmail({
  workflowName,
  workflowUrl,
  failedForMs,
  settingsUrl,
}: {
  workflowName: string;
  workflowUrl: string;
  failedForMs: number;
  settingsUrl: string;
}): EmailMessage {
  const name = displayName(workflowName);
  const intro = `Your workflow ${name} ran successfully after failing for ${formatElapsed(failedForMs)}.`;
  return {
    subject: `${name} is working again`,
    text: joinText([intro, `Open the workflow: ${workflowUrl}`, settingsLine(settingsUrl)]),
    html: emailLayout(
      [
        paragraph(intro),
        `<p>${link(workflowUrl, "Open the workflow")}</p>`,
        settingsFooter(settingsUrl),
      ].join(""),
    ),
  };
}

export function alertsPausedEmail({
  pausedMinutes,
  appUrl,
  settingsUrl,
}: {
  pausedMinutes: number;
  appUrl: string;
  settingsUrl: string;
}): EmailMessage {
  const duration = formatElapsed(pausedMinutes * minuteMs);
  const intro =
    "More of your workflows are failing, and you have reached the limit of failure emails for this hour.";
  const pause = `Failure emails are paused for about ${duration}. After that you will get one summary of the workflows that are still failing.`;
  return {
    subject: `Failure emails paused for about ${duration}`,
    text: joinText([intro, pause, `Open ChainOS: ${appUrl}`, settingsLine(settingsUrl)]),
    html: emailLayout(
      [
        paragraph(intro),
        paragraph(pause),
        `<p>${link(appUrl, "Open ChainOS")}</p>`,
        settingsFooter(settingsUrl),
      ].join(""),
    ),
  };
}

export function failingSummaryEmail({
  workflows,
  settingsUrl,
}: {
  workflows: { name: string; url: string; failures: number }[];
  settingsUrl: string;
}): EmailMessage {
  const shown = workflows.slice(0, maxSummaryItems).map((workflow) => ({
    name: displayName(workflow.name),
    url: workflow.url,
    failures: plural(workflow.failures, "failure"),
  }));
  const hidden = workflows.length - shown.length;
  const more = hidden > 0 ? `And ${hidden} more.` : null;
  const count = plural(workflows.length, "workflow");
  const intro = `${count} ${workflows.length === 1 ? "is" : "are"} failing.`;
  return {
    subject: `${intro.slice(0, -1)} in ChainOS`,
    text: joinText([
      intro,
      shown.map((item) => `- ${item.name}: ${item.failures}\n  ${item.url}`).join("\n"),
      ...(more ? [more] : []),
      settingsLine(settingsUrl),
    ]),
    html: emailLayout(
      [
        paragraph(intro),
        `<ul>${shown.map((item) => `<li>${link(item.url, item.name)}: ${escapeHtml(item.failures)}</li>`).join("")}</ul>`,
        more ? paragraph(more) : "",
        settingsFooter(settingsUrl),
      ].join(""),
    ),
  };
}
