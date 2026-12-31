import { describe, expect, test } from "bun:test";

import {
  alertsPausedEmail,
  failingSummaryEmail,
  formatElapsed,
  recoveredEmail,
  runFailedEmail,
  stillFailingEmail,
} from "./run-failure";

const settingsUrl = "https://app.example/settings/notifications";
const runUrl = "https://app.example/p/demo/wf_1/runs/run_1";
const hourMs = 3_600_000;

describe("formatElapsed", () => {
  test("shows durations with the right unit and plural", () => {
    expect(formatElapsed(20_000)).toBe("less than a minute");
    expect(formatElapsed(60_000)).toBe("1 minute");
    expect(formatElapsed(45 * 60_000)).toBe("45 minutes");
    expect(formatElapsed(hourMs)).toBe("1 hour");
    expect(formatElapsed(6 * hourMs)).toBe("6 hours");
    expect(formatElapsed(30 * hourMs)).toBe("30 hours");
    expect(formatElapsed(50 * hourMs)).toBe("2 days");
  });
});

describe("runFailedEmail", () => {
  test("names the workflow and includes the error, run link and settings link", () => {
    const email = runFailedEmail({
      workflowName: "Sync orders",
      errorMessage: "Request failed with status 500",
      runUrl,
      settingsUrl,
    });
    expect(email.subject).toBe("Workflow failed: Sync orders");
    expect(email.text).toContain("Sync orders failed.");
    expect(email.text).toContain("Request failed with status 500");
    expect(email.text).toContain(runUrl);
    expect(email.text).toContain("you will not get an email for every failed run");
    expect(email.text).toContain("A reminder follows");
    expect(email.text.trimEnd().endsWith(`settings: ${settingsUrl}`)).toBe(true);
    expect(email.html).toContain(`href="${runUrl}"`);
    expect(email.html).toContain(`href="${settingsUrl}"`);
  });

  test("escapes user-controlled names and errors in html", () => {
    const email = runFailedEmail({
      workflowName: `<script>alert("x")</script> 'quoted'`,
      errorMessage: `<img src=x onerror="alert(1)"> it's broken`,
      runUrl: `https://app.example/run?a=1&b="2"`,
      settingsUrl,
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(email.html).toContain("&#39;quoted&#39;");
    expect(email.html).toContain('href="https://app.example/run?a=1&amp;b=&quot;2&quot;"');
  });

  test("shortens very long names and errors", () => {
    const email = runFailedEmail({
      workflowName: "N".repeat(500),
      errorMessage: Array.from({ length: 2000 }, (_, i) => `line ${i} ${"x".repeat(50)}`).join(
        "\n",
      ),
      runUrl,
      settingsUrl,
    });
    expect(email.subject.length).toBeLessThan(100);
    expect(email.subject.endsWith("…")).toBe(true);
    expect(email.text.length).toBeLessThan(3500);
    expect(email.text).toContain("shortened, open the run for the full error");
    expect(email.text).toContain(runUrl);
    expect(email.text).toContain(settingsUrl);

    const oneLine = runFailedEmail({
      workflowName: "Sync",
      errorMessage: "y".repeat(10_000),
      runUrl,
      settingsUrl,
    });
    expect(oneLine.text.length).toBeLessThan(3000);
    expect(oneLine.text).toContain("shortened");
  });

  test("keeps the subject on one line when the name has newlines", () => {
    const email = runFailedEmail({
      workflowName: "Sync\norders",
      errorMessage: "boom",
      runUrl,
      settingsUrl,
    });
    expect(email.subject).toBe("Workflow failed: Sync orders");
  });
});

describe("stillFailingEmail", () => {
  const base = {
    workflowName: "Sync orders",
    errorMessage: "Timeout",
    runUrl,
    failingForMs: 6 * hourMs,
    settingsUrl,
  };

  test("reports duration, failure count, latest error and links", () => {
    const email = stillFailingEmail({ ...base, failures: 12, final: false });
    expect(email.subject).toBe("Sync orders is still failing");
    expect(email.text).toContain("failing for 6 hours");
    expect(email.text).toContain("There were 12 failed runs since the last email.");
    expect(email.text).toContain("Timeout");
    expect(email.text).toContain(runUrl);
    expect(email.text).toContain(settingsUrl);
    expect(email.text).not.toContain("last reminder");
  });

  test("uses the singular for one failure", () => {
    const email = stillFailingEmail({ ...base, failures: 1, final: false });
    expect(email.text).toContain("There was 1 failed run since the last email.");
  });

  test("says when it is the final reminder", () => {
    const email = stillFailingEmail({
      ...base,
      failingForMs: 50 * hourMs,
      failures: 3,
      final: true,
    });
    expect(email.subject).toBe("Last reminder: Sync orders is still failing");
    expect(email.text).toContain("failing for 2 days");
    expect(email.text).toContain("This is the last reminder for this problem.");
    expect(email.text).toContain("after the workflow succeeds and then fails again");
    expect(email.html).toContain("This is the last reminder for this problem.");
  });
});

describe("recoveredEmail", () => {
  test("says the workflow recovered and links to it", () => {
    const workflowUrl = "https://app.example/p/demo/wf_1";
    const email = recoveredEmail({
      workflowName: "Sync orders",
      workflowUrl,
      failedForMs: hourMs,
      settingsUrl,
    });
    expect(email.subject).toBe("Sync orders is working again");
    expect(email.text).toContain("ran successfully after failing for 1 hour.");
    expect(email.text).toContain(workflowUrl);
    expect(email.text).toContain(settingsUrl);
    expect(email.html).toContain(`href="${workflowUrl}"`);
  });
});

describe("alertsPausedEmail", () => {
  test("says emails are paused, for how long, and links to the app", () => {
    const appUrl = "https://app.example";
    const email = alertsPausedEmail({ pausedMinutes: 45, appUrl, settingsUrl });
    expect(email.subject).toBe("Failure emails paused for about 45 minutes");
    expect(email.text).toContain("paused for about 45 minutes");
    expect(email.text).toContain("one summary");
    expect(email.text).toContain(appUrl);
    expect(email.text).toContain(settingsUrl);
  });
});

describe("failingSummaryEmail", () => {
  test("lists each workflow with its failures and link", () => {
    const email = failingSummaryEmail({
      workflows: [
        { name: "Sync orders", url: "https://app.example/wf_1", failures: 1 },
        { name: "<b>Bad</b>", url: "https://app.example/wf_2", failures: 7 },
      ],
      settingsUrl,
    });
    expect(email.subject).toBe("2 workflows are failing in ChainOS");
    expect(email.text).toContain("- Sync orders: 1 failure\n  https://app.example/wf_1");
    expect(email.text).toContain("- <b>Bad</b>: 7 failures\n  https://app.example/wf_2");
    expect(email.text).toContain(settingsUrl);
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain("&lt;b&gt;Bad&lt;/b&gt;");
    expect(email.text).not.toContain("more.");
  });

  test("uses the singular for one workflow", () => {
    const email = failingSummaryEmail({
      workflows: [{ name: "Sync", url: "https://app.example/wf_1", failures: 2 }],
      settingsUrl,
    });
    expect(email.subject).toBe("1 workflow is failing in ChainOS");
  });

  test("shows at most 20 workflows", () => {
    const workflows = Array.from({ length: 25 }, (_, i) => ({
      name: `Workflow ${i + 1}`,
      url: `https://app.example/wf_${i + 1}`,
      failures: 2,
    }));
    const email = failingSummaryEmail({ workflows, settingsUrl });
    expect(email.subject).toBe("25 workflows are failing in ChainOS");
    expect(email.text).toContain("Workflow 20:");
    expect(email.text).not.toContain("Workflow 21:");
    expect(email.text).toContain("And 5 more.");
    expect(email.html.match(/<li>/g)?.length).toBe(20);
    expect(email.html).toContain("And 5 more.");
  });
});
