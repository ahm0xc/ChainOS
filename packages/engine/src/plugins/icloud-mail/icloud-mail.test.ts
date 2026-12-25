import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginFiles, PluginNet } from "../contract.ts";
import { bytesOfFile, fileValueOf } from "../files.ts";
import type { InlineFile } from "../files.ts";
import { installOf, nodeOf } from "../registry.ts";
import { decodeEmailId, encodeEmailId } from "./email-id.ts";
import type { ImapMailbox } from "./imap.ts";
import { accountKeyOf } from "./imap.ts";
import { mailboxIn } from "./message.ts";
import { pollNewEmail } from "./poll.ts";
import type { PollBudget } from "./poll.ts";
import type { ScriptStep } from "./test-socket.ts";
import { c, s, scriptedNet } from "./test-socket.ts";

const installed: InstallValues = {
  appleId: "jane.doe@icloud.com",
  password: "abcd-efgh-ijkl-mnop",
};
const uidValidity = 1712345678;
const plainToken = Buffer.from("\0jane.doe@icloud.com\0abcd-efgh-ijkl-mnop").toString("base64");

type Exchange = readonly [command: string, untagged: string] | ((tag: string) => ScriptStep[]);

function imap(
  exchanges: Exchange[],
  capabilities = "MOVE UIDPLUS LITERAL+",
  user = "jane.doe",
): ScriptStep[] {
  const steps: ScriptStep[] = [
    s("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready\r\n"),
    c(`A1 LOGIN "${user}" "abcd-efgh-ijkl-mnop"`),
    s(`A1 OK [CAPABILITY IMAP4rev1 ${capabilities}] authenticated\r\n`),
  ];
  let number = 2;
  for (const exchange of exchanges) {
    const tag = `A${number++}`;
    if (typeof exchange === "function") {
      steps.push(...exchange(tag));
      continue;
    }
    steps.push(c(`${tag} ${exchange[0]}`), s(`${exchange[1]}${tag} OK done\r\n`));
  }
  const tag = `A${number}`;
  steps.push(c(`${tag} LOGOUT`), s(`* BYE Logging out\r\n${tag} OK done\r\n`));
  return steps;
}

function smtp(from: string, recipients: string[]): ScriptStep[] {
  return [
    s("220 smtp.mail.me.com ESMTP\r\n"),
    c("EHLO [127.0.0.1]"),
    s("250-smtp.mail.me.com\r\n250 STARTTLS\r\n"),
    c("STARTTLS"),
    s("220 Ready to start TLS\r\n"),
    { tls: true },
    c("EHLO [127.0.0.1]"),
    s("250-smtp.mail.me.com\r\n250 AUTH PLAIN LOGIN\r\n"),
    c(`AUTH PLAIN ${plainToken}`),
    s("235 Authentication successful\r\n"),
    c(`MAIL FROM:<${from}>`),
    s("250 Ok\r\n"),
    ...recipients.flatMap((address) => [c(`RCPT TO:<${address}>`), s("250 Ok\r\n")]),
    c("DATA"),
    s("354 End data with <CR><LF>.<CR><LF>\r\n"),
    { capture: "\r\n.\r\n" },
    s("250 Ok: queued\r\n"),
    c("QUIT"),
    s("221 Bye\r\n"),
  ];
}

function opened(validity = uidValidity, uidNext = 45) {
  return `* 3 EXISTS\r\n* OK [UIDVALIDITY ${validity}] UIDs valid\r\n* OK [UIDNEXT ${uidNext}] next\r\n`;
}

function status(mailbox: string, uidNext: number, validity = uidValidity) {
  return [
    `STATUS "${mailbox}" (MESSAGES UIDNEXT UIDVALIDITY UNSEEN)`,
    `* STATUS "${mailbox}" (MESSAGES 3 UIDNEXT ${uidNext} UIDVALIDITY ${validity} UNSEEN 1)\r\n`,
  ] as const;
}

const headerItems = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER]<0.262144>)";

type Header = { uid: number; flags?: string; text: string };

function headersFetched(entries: Header[]) {
  return entries
    .map(
      (entry, index) =>
        `* ${index + 1} FETCH (UID ${entry.uid} FLAGS (${entry.flags ?? ""}) INTERNALDATE "15-Jan-2026 14:30:04 +0000" RFC822.SIZE ${Buffer.byteLength(entry.text) + 100} BODY[HEADER] {${Buffer.byteLength(entry.text)}}\r\n${entry.text})\r\n`,
    )
    .join("");
}

function header(uid: number, subject: string, from = "Ada Lovelace <ada@example.com>"): Header {
  return {
    uid,
    text: `From: ${from}\r\nTo: jane.doe@icloud.com\r\nSubject: ${subject}\r\nDate: Thu, 15 Jan 2026 09:30:00 -0500\r\nMessage-ID: <m${uid}@example.com>\r\n\r\n`,
  };
}

const listed = [
  '* LIST (\\HasNoChildren) "/" "INBOX"',
  '* LIST (\\HasNoChildren \\Sent) "/" "Sent Messages"',
  '* LIST (\\HasNoChildren \\Drafts) "/" "Drafts"',
  '* LIST (\\HasNoChildren \\Trash) "/" "Deleted Messages"',
  '* LIST (\\HasNoChildren \\Junk) "/" "Junk"',
  '* LIST (\\HasNoChildren \\Archive) "/" "Archive"',
  '* LIST (\\HasChildren \\Noselect) "/" "Clients"',
  '* LIST (\\HasNoChildren) "/" "Clients/Acme"',
]
  .map((line) => `${line}\r\n`)
  .join("");

const list = ['LIST "" "*"', listed] as const;

const files: PluginFiles = {
  create: async () => {
    throw new Error("Not used.");
  },
  bytes: async (file) => bytesOfFile(file as InlineFile),
  chunks: async function* () {
    yield new Uint8Array();
  },
};

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  net: PluginNet,
  values: InstallValues = installed,
  source: Record<string, JsonValue> = config,
  variables: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const result = await definition.run({
    node: { config: source },
    evaluate: async (expression: string) => variables[expression] ?? null,
    config: definition.config.parse(config),
    installed: values,
    net,
    files,
    limits: defaultLimits,
  } as never);
  return result.output as Record<string, JsonValue>;
}

async function poll(
  config: Record<string, JsonValue>,
  state: JsonValue,
  net: PluginNet,
  limit = 20,
) {
  const definition = nodeOf("icloud-mail.new_email");
  const spec = definition?.trigger?.poll;
  if (!definition || !spec) throw new Error("The trigger is not registered.");
  return spec.poll({
    config: definition.config.parse(config),
    installed,
    net,
    state,
    limit,
  } as never);
}

describe("icloud mail plugin", () => {
  test("is registered with its own hosts", () => {
    const definition = nodeOf("icloud-mail.send_email");
    expect(definition?.plugin.name).toBe("iCloud Mail");
    expect(definition?.plugin.hosts).toEqual(["imap.mail.me.com", "smtp.mail.me.com"]);
    expect(nodeOf("icloud-mail.new_email")?.pollMinutes({ interval: "15" })).toBe(15);
    expect(nodeOf("icloud-mail.new_email")?.pollMinutes({})).toBe(5);
  });

  test("the install test signs in and counts mailboxes", async () => {
    const fake = scriptedNet([imap([list])]);
    const message = await installOf("icloud-mail", "account")?.test?.({
      values: installed,
      net: fake.net,
      http: {} as never,
    });
    expect(message).toBe("Connected as jane.doe@icloud.com. Found 8 mailboxes.");
    expect(fake.requests[0]).toMatchObject({ host: "imap.mail.me.com", port: 993, tls: true });
  });

  test("send email goes out over SMTP with attachments and without a Bcc header", async () => {
    const fake = scriptedNet([
      smtp("jane.doe@icloud.com", ["ada@example.com", "grace@example.com", "boss@example.com"]),
    ]);
    const file = fileValueOf({
      name: "notes.txt",
      mimeType: "text/plain",
      bytes: new TextEncoder().encode("hello file"),
    });
    const output = await runAction(
      "icloud-mail.send_email",
      {
        to: "Ada Lovelace <ada@example.com>",
        cc: "grace@example.com",
        bcc: "boss@example.com",
        subject: "Hello",
        body: "Hi there",
        attachments: file,
      },
      fake.net,
    );
    expect(fake.requests[0]).toMatchObject({ host: "smtp.mail.me.com", port: 587, tls: false });
    const data = fake.captured[0] ?? "";
    expect(data).toContain("From: jane.doe@icloud.com\r\n");
    expect(data).toContain("To: Ada Lovelace <ada@example.com>\r\n");
    expect(data).toContain("Cc: grace@example.com\r\n");
    expect(data).not.toContain("Bcc:");
    expect(data).toContain("Subject: Hello\r\n");
    expect(data).toContain("Hi there");
    expect(data).toContain('Content-Disposition: attachment; filename="notes.txt"');
    expect(data).toContain(Buffer.from("hello file").toString("base64"));
    expect(output).toMatchObject({
      sent: true,
      subject: "Hello",
      from: "jane.doe@icloud.com",
      to: ["Ada Lovelace <ada@example.com>"],
      cc: ["grace@example.com"],
    });
    expect(String(output.messageId)).toMatch(/^<.+@icloud\.com>$/);
  });

  test("send email uses Send from and can file a copy in Sent Messages", async () => {
    const fake = scriptedNet([
      smtp("jane@example.com", ["ada@example.com"]),
      imap([
        list,
        (tag) => [
          { capture: "+}\r\n" },
          { capture: "Body END\r\n\r\n" },
          s(`${tag} OK [APPENDUID 1712345600 9] done\r\n`),
        ],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.send_email",
      { to: "ada@example.com", body: "Body END", saveToSent: "yes" },
      fake.net,
      { ...installed, sendFrom: "Jane Doe <jane@example.com>" },
    );
    expect(fake.captured[0]).toContain("From: Jane Doe <jane@example.com>\r\n");
    expect(fake.captured[1]).toStartWith('A3 APPEND "Sent Messages" (\\Seen) {');
    expect(fake.captured[2]).toContain(`Message-ID: ${output.messageId}`);
    expect(output.from).toBe("Jane Doe <jane@example.com>");
  });

  test("a sent email is still reported as sent when the copy cannot be saved", async () => {
    const fake = scriptedNet([smtp("jane.doe@icloud.com", ["ada@example.com"])]);
    const output = await runAction(
      "icloud-mail.send_email",
      { to: "ada@example.com", body: "Hi", saveToSent: "yes" },
      fake.net,
    );
    expect(output.sent).toBe(true);
    expect(output.warning).toBe(
      "The email was sent, but no copy was saved in Sent Messages. The script has no more connections.",
    );
  });

  test("a sent reply is still reported as sent when the copy cannot be saved", async () => {
    const fake = scriptedNet([
      imap([
        [`SELECT "INBOX"`, opened()],
        [`UID FETCH 42 ${headerItems}`, headersFetched([header(42, "Hi")])],
        ["UID STORE 42 +FLAGS.SILENT (\\Answered)", ""],
        ['LIST "" "*"', '* LIST (\\HasNoChildren) "/" "INBOX"\r\n'],
      ]),
      smtp("jane.doe@icloud.com", ["ada@example.com"]),
    ]);
    const output = await runAction(
      "icloud-mail.reply_to_email",
      { messageId: `INBOX:${uidValidity}:42`, body: "Hi", saveToSent: "yes" },
      fake.net,
    );
    expect(output.sent).toBe(true);
    expect(output.warning).toContain("This iCloud Mail account has no Sent Messages mailbox.");
  });

  test("a value beside an address cannot add recipients", async () => {
    const name = "Eve <evil@evil.com>, other@evil.com; more@evil.com";
    const fake = scriptedNet([
      smtp("jane.doe@icloud.com", ["ada@example.com", "a@x.com", "b@x.com"]),
    ]);
    const output = await runAction(
      "icloud-mail.send_email",
      { to: `${name} <ada@example.com>`, cc: "a@x.com,b@x.com", body: "Hi" },
      fake.net,
      installed,
      { to: "{{ name }} <ada@example.com>", cc: "{{ emails }}" },
      { name, emails: "a@x.com,b@x.com" },
    );
    expect(output.to).toHaveLength(1);
    expect(output.cc).toEqual(["a@x.com", "b@x.com"]);
    expect(fake.sockets.every((socket) => socket.remaining() === 0)).toBe(true);
  });

  test("a value in any recipient field is checked before anything is sent", async () => {
    for (const field of ["to", "cc", "bcc", "replyTo"]) {
      await expect(
        runAction(
          "icloud-mail.send_email",
          { to: "ada@example.com", [field]: "evil@evil.com, x@acme.com", body: "Hi" },
          noNet,
          installed,
          { to: "ada@example.com", [field]: "{{ user }}@acme.com" },
          { user: "evil@evil.com, x" },
        ),
      ).rejects.toThrow("is not an email address");
    }
    await expect(
      runAction(
        "icloud-mail.create_draft",
        { to: "evil@evil.com, x@acme.com", subject: "Plan" },
        noNet,
        installed,
        { to: "{{ user }}@acme.com" },
        { user: "evil@evil.com, x" },
      ),
    ).rejects.toThrow("is not an email address");
  });

  test("reply to email answers everyone, threads the reply and marks it answered", async () => {
    const original: Header = {
      uid: 42,
      text: "From: Ada Lovelace <ada@example.com>\r\nTo: jane.doe@icloud.com, grace@example.com\r\nCc: Team <team@example.com>\r\nSubject: Quarterly plan\r\nMessage-ID: <plan-1@example.com>\r\nReferences: <root@example.com>\r\n\r\n",
    };
    const fake = scriptedNet([
      imap([
        [`SELECT "INBOX"`, opened()],
        [`UID FETCH 42 ${headerItems}`, headersFetched([original])],
        ["UID STORE 42 +FLAGS.SILENT (\\Answered)", ""],
      ]),
      smtp("jane.doe@icloud.com", ["ada@example.com", "grace@example.com", "team@example.com"]),
    ]);
    const output = await runAction(
      "icloud-mail.reply_to_email",
      { messageId: `INBOX:${uidValidity}:42`, body: "Sounds good.", recipients: "all" },
      fake.net,
    );
    const data = fake.captured[0] ?? "";
    expect(data).toContain("Subject: Re: Quarterly plan\r\n");
    expect(data).toContain("In-Reply-To: <plan-1@example.com>\r\n");
    expect(data).toContain("References: <root@example.com> <plan-1@example.com>\r\n");
    expect(data).toContain("Cc: grace@example.com,\r\n Team <team@example.com>\r\n");
    expect(output).toMatchObject({
      sent: true,
      repliedTo: `INBOX:${uidValidity}:42`,
      subject: "Re: Quarterly plan",
      to: ["Ada Lovelace <ada@example.com>"],
      cc: ["grace@example.com", "Team <team@example.com>"],
    });
    expect(fake.sockets.every((socket) => socket.remaining() === 0)).toBe(true);
  });

  test("create draft appends to Drafts with the Draft flag and the Bcc header", async () => {
    const fake = scriptedNet([
      imap([
        list,
        (tag) => [
          { capture: "+}\r\n" },
          { capture: "Draft body END\r\n\r\n" },
          s(`${tag} OK [APPENDUID 1712345679 57] APPEND completed\r\n`),
        ],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.create_draft",
      { to: "ada@example.com", bcc: "boss@example.com", subject: "Plan", body: "Draft body END" },
      fake.net,
    );
    expect(fake.captured[0]).toStartWith('A3 APPEND "Drafts" (\\Draft \\Seen) {');
    expect(fake.captured[1]).toContain("Bcc: boss@example.com\r\n");
    expect(output).toMatchObject({ id: "Drafts:1712345679:57", mailbox: "Drafts" });
  });

  test("get email returns the parsed message with flags and attachments", async () => {
    const raw = [
      "From: Ada <ada@example.com>",
      "To: jane.doe@icloud.com",
      "Subject: Invoice",
      "Date: Thu, 15 Jan 2026 09:30:00 -0500",
      "Message-ID: <inv-1@example.com>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="b1"',
      "",
      "--b1",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Please find the invoice attached.",
      "--b1",
      'Content-Type: application/pdf; name="INV-1.pdf"',
      'Content-Disposition: attachment; filename="INV-1.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      "JVBERi0xLjQK",
      "--b1--",
      "",
    ].join("\r\n");
    const fake = scriptedNet([
      imap([
        [`EXAMINE "INBOX"`, opened()],
        [
          "UID FETCH 42 (UID FLAGS INTERNALDATE RFC822.SIZE)",
          `* 1 FETCH (UID 42 FLAGS (\\Seen \\Flagged) INTERNALDATE "15-Jan-2026 14:30:04 +0000" RFC822.SIZE ${raw.length})\r\n`,
        ],
        [
          "UID FETCH 42 (UID BODY.PEEK[])",
          `* 1 FETCH (UID 42 BODY[] {${raw.length}}\r\n${raw})\r\n`,
        ],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.get_email",
      { messageId: `INBOX:${uidValidity}:42` },
      fake.net,
    );
    expect(output).toMatchObject({
      id: `INBOX:${uidValidity}:42`,
      mailbox: "INBOX",
      from: "Ada <ada@example.com>",
      to: "jane.doe@icloud.com",
      subject: "Invoice",
      date: "Thu, 15 Jan 2026 09:30:00 -0500",
      sentAt: "2026-01-15T14:30:00.000Z",
      receivedAt: "2026-01-15T14:30:04.000Z",
      messageId: "<inv-1@example.com>",
      isRead: true,
      flagged: true,
      answered: false,
      truncated: false,
      attachments: [
        { filename: "INV-1.pdf", mimeType: "application/pdf", size: 9, isInline: false },
      ],
    });
    expect(String(output.text).trim()).toBe("Please find the invoice attached.");
    expect(output.snippet).toBe("Please find the invoice attached.");
  });

  test("an email ID from before iCloud renumbered the mailbox is refused", async () => {
    const fake = scriptedNet([imap([[`EXAMINE "INBOX"`, opened(1799999999)]])]);
    await expect(
      runAction("icloud-mail.get_email", { messageId: `INBOX:${uidValidity}:42` }, fake.net),
    ).rejects.toThrow("because iCloud renumbered the mailbox");
  });

  test("email IDs round trip and bad ones fail before connecting", async () => {
    const ref = { mailbox: "Work: 2026/Q1", uidValidity, uid: 7 };
    expect(decodeEmailId(encodeEmailId(ref))).toEqual(ref);
    await expect(
      runAction("icloud-mail.get_email", { messageId: "18c2f4a9b7d3e610" }, noNet),
    ).rejects.toThrow("is not an iCloud Mail email ID");
  });

  test("mailbox names resolve case-insensitively and through aliases", () => {
    const mailboxes: ImapMailbox[] = [
      { name: "INBOX", delimiter: "/", flags: [], specialUse: "inbox", selectable: true },
      { name: "Sent Messages", delimiter: "/", flags: [], specialUse: "sent", selectable: true },
      {
        name: "Deleted Messages",
        delimiter: "/",
        flags: [],
        specialUse: "trash",
        selectable: true,
      },
      { name: "Clients", delimiter: "/", flags: [], specialUse: null, selectable: false },
      { name: "Clients/Acme", delimiter: "/", flags: [], specialUse: null, selectable: true },
    ];
    expect(mailboxIn(mailboxes, "sent").name).toBe("Sent Messages");
    expect(mailboxIn(mailboxes, "TRASH").name).toBe("Deleted Messages");
    expect(mailboxIn(mailboxes, "clients/acme").name).toBe("Clients/Acme");
    expect(() => mailboxIn(mailboxes, "Clients")).toThrow("cannot hold emails");
    expect(() => mailboxIn(mailboxes, "Receipts")).toThrow(
      "iCloud Mail has no mailbox called Receipts",
    );
  });

  test("search emails filters on the server and returns the newest first", async () => {
    const fake = scriptedNet([
      imap([
        list,
        [`EXAMINE "Archive"`, opened(1712345690)],
        [`UID SEARCH SINCE 1-Jan-2026 FROM "billing@example.com" UNSEEN`, "* SEARCH 3 7 9 12\r\n"],
        [
          `UID FETCH 9,12 ${headerItems}`,
          headersFetched([header(9, "Older"), { ...header(12, "Newer"), flags: "\\Flagged" }]),
        ],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.search_emails",
      {
        mailbox: "archive",
        from: "billing@example.com",
        status: "unread",
        since: "2026-01-01",
        maxResults: "2",
      },
      fake.net,
    );
    expect(output.count).toBe(2);
    expect(output.hasMore).toBe(true);
    const emails = output.emails as Record<string, JsonValue>[];
    expect(emails.map((email) => email.id)).toEqual([
      "Archive:1712345690:12",
      "Archive:1712345690:9",
    ]);
    expect(emails[0]).toMatchObject({
      subject: "Newer",
      flagged: true,
      isRead: false,
      snippet: null,
    });
  });

  test("update email marks an email as read", async () => {
    const fake = scriptedNet([
      imap([
        [`SELECT "INBOX"`, opened()],
        ["UID STORE 42 +FLAGS.SILENT (\\Seen)", ""],
        [`UID FETCH 42 ${headerItems}`, headersFetched([{ ...header(42, "Hi"), flags: "\\Seen" }])],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.update_email",
      { messageId: `INBOX:${uidValidity}:42`, action: "mark_read" },
      fake.net,
    );
    expect(output).toMatchObject({ id: `INBOX:${uidValidity}:42`, isRead: true, subject: "Hi" });
  });

  test("update email archives and returns the new ID", async () => {
    const fake = scriptedNet([
      imap([
        [`SELECT "INBOX"`, opened()],
        list,
        [`UID FETCH 42 ${headerItems}`, headersFetched([header(42, "Hi")])],
        [`UID MOVE 42 "Archive"`, "* OK [COPYUID 1712345690 42 311] Moved\r\n* 1 EXPUNGE\r\n"],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.update_email",
      { messageId: `INBOX:${uidValidity}:42`, action: "archive" },
      fake.net,
    );
    expect(output).toMatchObject({ id: "Archive:1712345690:311", mailbox: "Archive" });
  });

  test("update email moves to Trash and leaves id null when the server has no new UID", async () => {
    const fake = scriptedNet([
      imap([
        [`SELECT "INBOX"`, opened()],
        list,
        [`UID FETCH 42 ${headerItems}`, headersFetched([header(42, "Hi")])],
        [`UID MOVE 42 "Deleted Messages"`, "* 1 EXPUNGE\r\n"],
      ]),
    ]);
    const output = await runAction(
      "icloud-mail.update_email",
      { messageId: `INBOX:${uidValidity}:42`, action: "trash" },
      fake.net,
    );
    expect(output).toMatchObject({ id: null, mailbox: "Deleted Messages" });
  });

  test("list mailboxes reports special use and counts", async () => {
    const selectable = [
      "INBOX",
      "Sent Messages",
      "Drafts",
      "Deleted Messages",
      "Junk",
      "Archive",
      "Clients/Acme",
    ];
    const fake = scriptedNet([imap([list, ...selectable.map((name) => status(name, 10))])]);
    const output = await runAction("icloud-mail.list_mailboxes", {}, fake.net);
    expect(output.count).toBe(8);
    const mailboxes = output.mailboxes as Record<string, JsonValue>[];
    expect(mailboxes[1]).toEqual({
      name: "Sent Messages",
      specialUse: "sent",
      selectable: true,
      totalCount: 3,
      unreadCount: 1,
    });
    expect(mailboxes[6]).toEqual({
      name: "Clients",
      specialUse: null,
      selectable: false,
      totalCount: null,
      unreadCount: null,
    });
  });
});

const pollHeaderItems = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER]<0.65536>)";
const bodyItems = "(UID BODY.PEEK[]<0.5242881>)";

function bodyFetched(uid: number, text: string) {
  return `* 1 FETCH (UID ${uid} BODY[]<0> {${Buffer.byteLength(text)}}\r\n${text})\r\n`;
}

function fullText(uid: number, subject: string) {
  return `${header(uid, subject).text.slice(0, -2)}\r\nBody of ${subject}.\r\n`;
}

function newMail(uids: number[], uidNext: number): Exchange[] {
  return [
    status("INBOX", uidNext),
    [`EXAMINE "INBOX"`, opened(uidValidity, uidNext)],
    [`UID SEARCH UID ${uids[0]}:*`, `* SEARCH ${uids.join(" ")}\r\n`],
  ];
}

async function pollFull(state: JsonValue, net: PluginNet, budget?: PollBudget) {
  return pollNewEmail({
    net,
    installed,
    state,
    limit: 20,
    filters: { mailbox: "", from: "", subject: "", status: "any", content: "full" },
    budget,
  });
}

describe("icloud mail new email trigger", () => {
  test("the first check records a baseline and starts nothing", async () => {
    const fake = scriptedNet([imap([status("INBOX", 45)])]);
    const result = await poll({}, null, fake.net);
    expect(result).toEqual({
      items: [],
      state: {
        account: await accountKeyOf("jane.doe@icloud.com"),
        mailbox: "INBOX",
        login: "name",
        uidValidity,
        uidNext: 45,
      },
    });
  });

  test("returns new emails oldest first, up to the limit", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const fake = scriptedNet([
      imap([
        status("INBOX", 48),
        [`EXAMINE "INBOX"`, opened(uidValidity, 48)],
        ["UID SEARCH UID 45:*", "* SEARCH 45 46 47\r\n"],
        [
          `UID FETCH 45:46 ${pollHeaderItems}`,
          headersFetched([header(45, "First"), header(46, "Second")]),
        ],
      ]),
    ]);
    const result = await poll(
      { content: "headers" },
      { account, mailbox: "INBOX", uidValidity, uidNext: 45 },
      fake.net,
      2,
    );
    const items = result.items as Record<string, JsonValue>[];
    expect(items.map((item) => item.subject)).toEqual(["First", "Second"]);
    expect(items[0]?.id).toBe(`INBOX:${uidValidity}:45`);
    expect(result.state).toEqual({
      account,
      mailbox: "INBOX",
      login: "name",
      uidValidity,
      uidNext: 47,
    });
  });

  test("filters on the headers so the cursor moves past emails that do not match", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const invoice = fullText(46, "Invoice 12");
    const fake = scriptedNet([
      imap([
        ...newMail([45, 46], 47),
        [
          `UID FETCH 45:46 ${pollHeaderItems}`,
          headersFetched([header(45, "Lunch?"), header(46, "Invoice 12")]),
        ],
        [`UID FETCH 46 ${bodyItems}`, bodyFetched(46, invoice)],
      ]),
    ]);
    const result = await poll(
      { subject: "invoice" },
      { account, mailbox: "INBOX", uidValidity, uidNext: 45 },
      fake.net,
    );
    const items = result.items as Record<string, JsonValue>[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: `INBOX:${uidValidity}:46`,
      subject: "Invoice 12",
      truncated: false,
    });
    expect(String(items[0]?.text).trim()).toBe("Body of Invoice 12.");
    expect(result.state).toEqual({
      account,
      mailbox: "INBOX",
      login: "name",
      uidValidity,
      uidNext: 47,
    });
  });

  test("delivers an email the server will not send whole with its headers only", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const fake = scriptedNet([
      imap([
        ...newMail([45, 46], 47),
        [
          `UID FETCH 45:46 ${pollHeaderItems}`,
          headersFetched([header(45, "Broken"), header(46, "Fine")]),
        ],
        (tag) => [
          c(`${tag} UID FETCH 45 ${bodyItems}`),
          s(`${tag} NO [SERVERBUG] Could not read the message\r\n`),
        ],
        [`UID FETCH 46 ${bodyItems}`, bodyFetched(46, fullText(46, "Fine"))],
      ]),
    ]);
    const result = await pollFull(
      { account, mailbox: "INBOX", uidValidity, uidNext: 45 },
      fake.net,
    );
    const items = result.items as Record<string, JsonValue>[];
    expect(items.map((item) => [item.subject, item.truncated, item.messageId])).toEqual([
      ["Broken", true, "<m45@example.com>"],
      ["Fine", false, "<m46@example.com>"],
    ]);
    expect(result.state).toMatchObject({ uidNext: 47 });
  });

  test("stops at the byte budget and resumes from the first email it did not deliver", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const fake = scriptedNet([
      imap([
        ...newMail([45, 46, 47], 48),
        [
          `UID FETCH 45:47 ${pollHeaderItems}`,
          headersFetched([header(45, "One"), header(46, "Two"), header(47, "Three")]),
        ],
        [`UID FETCH 45 ${bodyItems}`, bodyFetched(45, fullText(45, "One"))],
      ]),
    ]);
    const result = await pollFull(
      { account, mailbox: "INBOX", uidValidity, uidNext: 45 },
      fake.net,
      { ms: 20_000, bytes: 50 },
    );
    expect((result.items as Record<string, JsonValue>[]).map((item) => item.subject)).toEqual([
      "One",
    ]);
    expect(result.state).toMatchObject({ uidNext: 46 });
  });

  test("returns what it has when the time budget runs out during a fetch", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const fake = scriptedNet([
      imap([
        ...newMail([45, 46], 47),
        [
          `UID FETCH 45:46 ${pollHeaderItems}`,
          headersFetched([header(45, "Quick"), header(46, "Stalls")]),
        ],
        [`UID FETCH 45 ${bodyItems}`, bodyFetched(45, fullText(45, "Quick"))],
        (tag) => [c(`${tag} UID FETCH 46 ${bodyItems}`)],
      ]),
    ]);
    const result = await pollFull(
      { account, mailbox: "INBOX", uidValidity, uidNext: 45 },
      fake.net,
      { ms: 300, bytes: 1 << 20 },
    );
    const items = result.items as Record<string, JsonValue>[];
    expect(items.map((item) => [item.subject, item.truncated])).toEqual([["Quick", false]]);
    expect(result.state).toMatchObject({ uidNext: 46 });
    expect(fake.sockets[0]?.closed()).toBe(true);
  });

  test("moves past an email that never arrives in time by delivering its headers", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const fake = scriptedNet([
      imap([
        ...newMail([46, 47], 48),
        [
          `UID FETCH 46:47 ${pollHeaderItems}`,
          headersFetched([header(46, "Stalls"), header(47, "Later")]),
        ],
        (tag) => [c(`${tag} UID FETCH 46 ${bodyItems}`)],
      ]),
    ]);
    const result = await pollFull(
      { account, mailbox: "INBOX", uidValidity, uidNext: 46 },
      fake.net,
      { ms: 300, bytes: 1 << 20 },
    );
    const items = result.items as Record<string, JsonValue>[];
    expect(items.map((item) => [item.subject, item.truncated])).toEqual([["Stalls", true]]);
    expect(result.state).toMatchObject({ uidNext: 47 });
  });

  test("signs in with the login name saved in the state", async () => {
    const email = "saved.login@icloud.com";
    const account = await accountKeyOf(email);
    const fake = scriptedNet([imap([status("INBOX", 50)], "MOVE UIDPLUS LITERAL+", email)]);
    const result = await pollNewEmail({
      net: fake.net,
      installed: { ...installed, appleId: email },
      state: { account, mailbox: "INBOX", login: "address", uidValidity, uidNext: 50 },
      limit: 20,
      filters: { mailbox: "", from: "", subject: "", status: "any", content: "full" },
    });
    expect(result.state).toMatchObject({ login: "address", uidNext: 50 });
  });

  test("starts over when the account, mailbox or UIDVALIDITY changed", async () => {
    const account = await accountKeyOf("jane.doe@icloud.com");
    const baseline = { account, mailbox: "INBOX", login: "name", uidValidity, uidNext: 50 };
    const otherAccount = scriptedNet([imap([status("INBOX", 50)])]);
    expect(
      await poll(
        {},
        {
          account: await accountKeyOf("john@icloud.com"),
          mailbox: "INBOX",
          login: "address",
          uidValidity,
          uidNext: 3,
        },
        otherAccount.net,
      ),
    ).toEqual({ items: [], state: baseline });
    const otherMailbox = scriptedNet([imap([status("INBOX", 50)])]);
    expect(
      await poll({}, { account, mailbox: "Junk", uidValidity, uidNext: 3 }, otherMailbox.net),
    ).toEqual({ items: [], state: baseline });
    const renumbered = scriptedNet([imap([status("INBOX", 50, 1799999999)])]);
    expect(
      await poll({}, { account, mailbox: "INBOX", uidValidity, uidNext: 3 }, renumbered.net),
    ).toEqual({ items: [], state: { ...baseline, uidValidity: 1799999999 } });
  });
});
