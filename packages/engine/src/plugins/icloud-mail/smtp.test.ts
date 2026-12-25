import { describe, expect, test } from "bun:test";

import { sendSmtp, smtpData } from "./smtp.ts";
import type { ScriptStep } from "./test-socket.ts";
import { c, s, scriptedNet } from "./test-socket.ts";

const credentials = { email: "jane.doe@icloud.com", password: "abcd-efgh-ijkl-mnop" };
const plainToken = Buffer.from("\0jane.doe@icloud.com\0abcd-efgh-ijkl-mnop").toString("base64");
const message = new TextEncoder().encode("Subject: hi\n\n.leading dot\nline\r\n..two\rlast");
const data = smtpData(message);

function opening(authLine = "250-AUTH LOGIN PLAIN ATOKEN", size = "20971520"): ScriptStep[] {
  return [
    s("220 smtp.mail.me.com ESMTP\r\n"),
    c("EHLO [127.0.0.1]"),
    s("250-smtp.mail.me.com\r\n250-SIZE 20971520\r\n250-STARTTLS\r\n250 8BITMIME\r\n"),
    c("STARTTLS"),
    s("220 2.0.0 Ready to start TLS\r\n"),
    { tls: true },
    c("EHLO [127.0.0.1]"),
    s(`250-smtp.mail.me.com\r\n${authLine}\r\n250-SIZE ${size}\r\n250 ENHANCEDSTATUSCODES\r\n`),
  ];
}

describe("SMTP", () => {
  test("dot-stuffs and normalises line endings", () => {
    expect(new TextDecoder().decode(data)).toBe(
      "Subject: hi\r\n\r\n..leading dot\r\nline\r\n...two\r\nlast\r\n.\r\n",
    );
  });

  for (const chunkSize of [1, 1000]) {
    test(`sends through STARTTLS with AUTH PLAIN (chunks of ${chunkSize})`, async () => {
      const fake = scriptedNet(
        [
          [
            ...opening(),
            c(`AUTH PLAIN ${plainToken}`),
            s("235 2.7.0 Authentication successful\r\n"),
            c(`MAIL FROM:<jane.doe@icloud.com> SIZE=${data.length}`),
            s("250 2.1.0 Ok\r\n"),
            c("RCPT TO:<a@example.com>"),
            s("250 2.1.5 Ok\r\n"),
            c("RCPT TO:<b@example.com>"),
            s("250 2.1.5 Ok\r\n"),
            c("DATA"),
            s("354 End data with <CR><LF>.<CR><LF>\r\n"),
            { capture: "\r\n.\r\n" },
            s("250 2.0.0 Ok: queued as ABC123\r\n"),
            c("QUIT"),
            s("221 2.0.0 Bye\r\n"),
          ],
        ],
        { chunkSize },
      );
      const result = await sendSmtp(
        fake.net,
        credentials,
        {
          from: "jane.doe@icloud.com",
          recipients: ["a@example.com", "b@example.com", "a@example.com"],
        },
        message,
      );
      expect(result).toEqual({
        accepted: ["a@example.com", "b@example.com"],
        reply: "250 2.0.0 Ok: queued as ABC123",
      });
      expect(fake.requests).toEqual([
        { host: "smtp.mail.me.com", port: 587, tls: false, timeoutMs: 60_000 },
      ]);
      expect(fake.sockets[0]?.tls()).toBe(true);
      expect(fake.sockets[0]?.remaining()).toBe(0);
      expect(fake.sockets[0]?.closed()).toBe(true);
      expect(fake.captured).toEqual([Buffer.from(data).toString("latin1")]);
    });
  }

  test("falls back to AUTH LOGIN", async () => {
    const fake = scriptedNet([
      [
        ...opening("250-AUTH LOGIN"),
        c("AUTH LOGIN"),
        s("334 VXNlcm5hbWU6\r\n"),
        c(Buffer.from("jane.doe@icloud.com").toString("base64")),
        s("334 UGFzc3dvcmQ6\r\n"),
        c(Buffer.from("abcd-efgh-ijkl-mnop").toString("base64")),
        s("535 5.7.8 Authentication credentials invalid\r\n"),
      ],
    ]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com"] },
        message,
      ),
    ).rejects.toThrow("Create a new app-specific password at account.apple.com");
    expect(fake.sockets[0]?.closed()).toBe(true);
  });

  test("explains a rejected password", async () => {
    const fake = scriptedNet([
      [
        ...opening(),
        c(`AUTH PLAIN ${plainToken}`),
        s("535 5.7.8 Error: authentication failed\r\n"),
      ],
    ]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com"] },
        message,
      ),
    ).rejects.toThrow(
      "iCloud Mail did not accept the email address or app-specific password for sending.",
    );
  });

  test("never repeats the server's text when signing in fails", async () => {
    for (const [reply, expected] of [
      [`501 5.5.4 Cannot decode ${plainToken}`, "iCloud Mail could not sign in (501)."],
      [`454 4.7.0 Busy ${plainToken}`, "iCloud Mail could not sign in right now (454)."],
    ] as const) {
      const fake = scriptedNet([[...opening(), c(`AUTH PLAIN ${plainToken}`), s(`${reply}\r\n`)]]);
      const failure = sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com"] },
        message,
      );
      await expect(failure).rejects.toThrow(expected);
      await expect(failure).rejects.not.toThrow(plainToken);
    }
  });

  test("names a rejected recipient and sends nothing", async () => {
    const fake = scriptedNet([
      [
        ...opening(),
        c(`AUTH PLAIN ${plainToken}`),
        s("235 2.7.0 ok\r\n"),
        c(`MAIL FROM:<jane.doe@icloud.com> SIZE=${data.length}`),
        s("250 ok\r\n"),
        c("RCPT TO:<a@example.com>"),
        s("250 ok\r\n"),
        c("RCPT TO:<nobody@example.com>"),
        s("550 5.1.1 <nobody@example.com>: Recipient address rejected: User unknown\r\n"),
        c("RSET"),
        s("250 2.0.0 Ok\r\n"),
      ],
    ]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com", "nobody@example.com"] },
        message,
      ),
    ).rejects.toThrow(
      "iCloud Mail refused this recipient, so the email was not sent: nobody@example.com (550 5.1.1 <nobody@example.com>: Recipient address rejected: User unknown)",
    );
    expect(fake.sockets[0]?.remaining()).toBe(0);
  });

  test("refuses a message larger than the SIZE limit before sending it", async () => {
    const fake = scriptedNet([
      [...opening(undefined, "10"), c(`AUTH PLAIN ${plainToken}`), s("235 ok\r\n")],
    ]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com"] },
        message,
      ),
    ).rejects.toThrow("which is more than the 0 MB iCloud Mail accepts");
  });

  test("refuses to sign in without STARTTLS", async () => {
    const fake = scriptedNet([
      [s("220 hi\r\n"), c("EHLO [127.0.0.1]"), s("250-hi\r\n250 AUTH PLAIN\r\n")],
    ]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com"] },
        message,
      ),
    ).rejects.toThrow("did not offer an encrypted connection");
  });

  test("rejects addresses with control characters before connecting", async () => {
    const fake = scriptedNet([]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a\0b@example.com"] },
        message,
      ),
    ).rejects.toThrow("is not an email address");
    expect(fake.requests).toEqual([]);
  });

  test("rejects addresses that could inject SMTP commands", async () => {
    const fake = scriptedNet([]);
    await expect(
      sendSmtp(
        fake.net,
        credentials,
        { from: "jane.doe@icloud.com", recipients: ["a@example.com>\r\nRCPT TO:<b@example.com"] },
        message,
      ),
    ).rejects.toThrow("is not an email address");
    expect(fake.requests).toEqual([]);
  });
});
