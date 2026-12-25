import { describe, expect, test } from "bun:test";

import { decodeEmailId, encodeEmailId, newMailSince, openEmail } from "./email-id.ts";
import { compressUids, parseResponse } from "./imap-wire.ts";
import type { ImapClient } from "./imap.ts";
import { searchCriteria, specialMailbox, withImap } from "./imap.ts";
import type { ScriptStep } from "./test-socket.ts";
import { c, s, scriptedNet } from "./test-socket.ts";
import { decodeMailboxName, encodeMailboxName } from "./utf7.ts";

const credentials = { email: "jane.doe@icloud.com", password: "abcd-efgh-ijkl-mnop" };

function signedIn(capabilities: string, steps: ScriptStep[], logoutTag: string): ScriptStep[] {
  return [
    s(`* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] iSCREAM ready\r\n`),
    c(`A1 LOGIN "jane.doe" "abcd-efgh-ijkl-mnop"`),
    s(`A1 OK [CAPABILITY IMAP4rev1 ${capabilities}] user jane.doe authenticated\r\n`),
    ...steps,
    c(`${logoutTag} LOGOUT`),
    s(`* BYE Logging out\r\n${logoutTag} OK LOGOUT completed\r\n`),
  ];
}

async function run<T>(
  steps: ScriptStep[],
  task: (client: ImapClient) => Promise<T>,
  options: {
    chunkSize?: number;
    maxResponseBytes?: number;
    credentials?: { email: string; password: string };
  } = {},
) {
  const fake = scriptedNet([steps], { chunkSize: options.chunkSize });
  const result = await withImap(fake.net, options.credentials ?? credentials, undefined, task, {
    maxResponseBytes: options.maxResponseBytes,
  });
  return { result, fake };
}

const examineInbox = [
  c(`A2 EXAMINE "INBOX"`),
  s(
    "* 3 EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)\r\n* OK [PERMANENTFLAGS ()] No permanent flags permitted\r\n* OK [UIDVALIDITY 1712345678] UIDs valid\r\n* OK [UIDNEXT 45] Predicted next UID\r\nA2 OK [READ-ONLY] EXAMINE completed\r\n",
  ),
];

const header42 =
  'From: Ada <ada@example.com>\r\nSubject: tricky ) "quote" {3}\r\nMessage-ID: <m42@example.com>\r\n\r\n';
const header44 = "From: bob@example.com\r\nSubject: second\r\n\r\n";

describe("IMAP response parsing", () => {
  test("reads quoted strings with escapes, NIL and nested lists", () => {
    const response = parseResponse({
      lines: [
        '* 1 FETCH (UID 9 ENVELOPE ("Mon, 1 Jan 2026" "a \\"b\\" \\\\ c" ((NIL NIL "ada" "example.com")) NIL) FLAGS (\\Seen $Forwarded))',
      ],
      literals: [],
    });
    expect(response).toEqual({
      kind: "data",
      values: [
        "1",
        "FETCH",
        [
          "UID",
          "9",
          "ENVELOPE",
          ["Mon, 1 Jan 2026", 'a "b" \\ c', [[null, null, "ada", "example.com"]], null],
          "FLAGS",
          ["\\Seen", "$Forwarded"],
        ],
      ],
    });
  });

  test("reads response codes and keeps section names whole", () => {
    expect(
      parseResponse({ lines: ["A7 OK [COPYUID 38505 304,319:320 3956:3958] Done"], literals: [] }),
    ).toEqual({
      kind: "tagged",
      tag: "A7",
      status: "OK",
      code: ["COPYUID", "38505", "304,319:320", "3956:3958"],
      text: "Done",
    });
    const literal = new Uint8Array([104, 105]);
    expect(
      parseResponse({
        lines: ["* 2 FETCH (BODY[HEADER.FIELDS (FROM TO)] {2}", " UID 4)"],
        literals: [literal],
      }),
    ).toEqual({
      kind: "data",
      values: ["2", "FETCH", ["BODY[HEADER.FIELDS (FROM TO)]", literal, "UID", "4"]],
    });
    expect(parseResponse({ lines: ["+ Ready for literal data"], literals: [] })).toEqual({
      kind: "continuation",
      text: "Ready for literal data",
    });
  });

  test("builds UID sets", () => {
    expect(compressUids([5, 3, 4, 9, 1, 10, 4])).toBe("1,3:5,9:10");
  });
});

describe("modified UTF-7 mailbox names", () => {
  test("decodes and encodes RFC 3501 examples", () => {
    expect(decodeMailboxName("~peter/mail/&U,BTFw-/&ZeVnLIqe-")).toBe("~peter/mail/台北/日本語");
    expect(encodeMailboxName("~peter/mail/台北/日本語")).toBe("~peter/mail/&U,BTFw-/&ZeVnLIqe-");
    expect(encodeMailboxName("Tom & Jerry")).toBe("Tom &- Jerry");
    expect(decodeMailboxName("Tom &- Jerry")).toBe("Tom & Jerry");
    expect(decodeMailboxName("broken &!!- name")).toBe("broken &!!- name");
    expect(encodeMailboxName("Été")).toBe("&AMk-t&AOk-");
  });
});

describe("IMAP client", () => {
  const listSteps = (logoutTag: string) => [
    c(`A3 LIST "" "*"`),
    s(
      [
        '* LIST (\\HasNoChildren) "/" "INBOX"',
        '* LIST (\\HasNoChildren \\Sent) "/" "Sent Messages"',
        '* LIST (\\HasNoChildren \\Trash) "/" "Deleted Messages"',
        '* LIST (\\HasNoChildren) "/" Drafts',
        '* LIST (\\HasNoChildren) "/" "&AMk-t&AOk-"',
        '* LIST (\\Noselect \\HasChildren) "/" Projects',
        '* LIST (\\HasNoChildren) "/" {11}',
        "Projects/Q1",
        '* LIST (\\HasNoChildren) "/" "Tom \\"Q\\" &- co"',
        "A3 OK LIST completed",
        "",
      ].join("\r\n"),
    ),
    c(`${logoutTag} LOGOUT`),
    s(`* BYE Logging out\r\n${logoutTag} OK LOGOUT completed\r\n`),
  ];

  for (const chunkSize of [1, 3, 64]) {
    test(`falls back to the full address and lists mailboxes (chunks of ${chunkSize})`, async () => {
      const email = `fallback${chunkSize}@icloud.com`;
      const steps: ScriptStep[] = [
        s("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] iSCREAM ready\r\n"),
        c(`A1 LOGIN "fallback${chunkSize}" "abcd-efgh-ijkl-mnop"`),
        s("A1 NO [AUTHENTICATIONFAILED] Authentication failed.\r\n"),
        c(`A2 LOGIN "${email}" "abcd-efgh-ijkl-mnop"`),
        s("A2 OK [CAPABILITY IMAP4rev1 MOVE UIDPLUS SPECIAL-USE] Authenticated\r\n"),
        ...listSteps("A4"),
      ];
      const { result, fake } = await run(
        steps,
        async (client) => ({ user: client.user(), mailboxes: await client.listMailboxes() }),
        { chunkSize, credentials: { ...credentials, email } },
      );
      expect(fake.requests).toEqual([
        { host: "imap.mail.me.com", port: 993, tls: true, timeoutMs: 60_000 },
      ]);
      expect(fake.sockets[0]?.remaining()).toBe(0);
      expect(fake.sockets[0]?.closed()).toBe(true);
      expect(result.user).toBe(email);
      expect(
        result.mailboxes.map((mailbox) => [mailbox.name, mailbox.specialUse, mailbox.selectable]),
      ).toEqual([
        ["INBOX", "inbox", true],
        ["Sent Messages", "sent", true],
        ["Deleted Messages", "trash", true],
        ["Drafts", "drafts", true],
        ["Été", null, true],
        ["Projects", null, false],
        ["Projects/Q1", null, true],
        ['Tom "Q" & co', null, true],
      ]);
      expect(result.mailboxes[1]?.delimiter).toBe("/");
      expect(specialMailbox(result.mailboxes, "trash")?.name).toBe("Deleted Messages");
    });
  }

  test("explains a rejected app-specific password", async () => {
    const steps = [
      s("* OK [CAPABILITY IMAP4rev1] ready\r\n"),
      c(`A1 LOGIN "jane.doe" "abcd-efgh-ijkl-mnop"`),
      s("A1 NO [AUTHENTICATIONFAILED] Authentication failed.\r\n"),
      c(`A2 LOGIN "jane.doe@icloud.com" "abcd-efgh-ijkl-mnop"`),
      s("A2 NO [AUTHENTICATIONFAILED] Authentication failed.\r\n"),
      c("A3 LOGOUT"),
      s("* BYE\r\nA3 OK bye\r\n"),
    ];
    const fake = scriptedNet([steps]);
    const failure = withImap(fake.net, credentials, undefined, async () => "never");
    await expect(failure).rejects.toThrow(
      "iCloud Mail did not accept the email address or app-specific password. Create a new app-specific password at account.apple.com",
    );
    expect(fake.sockets[0]?.closed()).toBe(true);
  });

  test("hints at the iCloud address when the email is not an Apple one", async () => {
    const steps = [
      s("* OK ready\r\n"),
      c("A1 CAPABILITY"),
      s("* CAPABILITY IMAP4rev1\r\nA1 OK done\r\n"),
      c(`A2 LOGIN "jane" "pw"`),
      s("A2 NO Authentication failed.\r\n"),
      c(`A3 LOGIN "jane@gmail.com" "pw"`),
      s("A3 NO Authentication failed.\r\n"),
      c("A4 LOGOUT"),
      s("A4 OK bye\r\n"),
    ];
    const fake = scriptedNet([steps]);
    await expect(
      withImap(fake.net, { email: "jane@gmail.com", password: "pw" }, undefined, async () => null),
    ).rejects.toThrow("ending in @icloud.com, @me.com or @mac.com");
  });

  test("does not retry the login when iCloud is unavailable", async () => {
    const steps = [
      s("* OK [CAPABILITY IMAP4rev1] ready\r\n"),
      c(`A1 LOGIN "jane.doe" "abcd-efgh-ijkl-mnop"`),
      s("A1 NO [UNAVAILABLE] Try again later\r\n"),
      c("A2 LOGOUT"),
      s("A2 OK bye\r\n"),
    ];
    const fake = scriptedNet([steps]);
    const failure = withImap(fake.net, credentials, undefined, async () => null);
    await expect(failure).rejects.toThrow("iCloud Mail refused LOGIN (NO UNAVAILABLE).");
    await expect(failure).rejects.not.toThrow("Try again later");
  });

  test("never repeats the server's text when LOGIN is refused", async () => {
    const echoed = Buffer.from("jane.doe abcd-efgh-ijkl-mnop").toString("base64");
    const steps = [
      s("* OK [CAPABILITY IMAP4rev1] ready\r\n"),
      c(`A1 LOGIN "jane.doe" "abcd-efgh-ijkl-mnop"`),
      s(`A1 BAD [${echoed}] Invalid argument ${echoed}\r\n`),
      c("A2 LOGOUT"),
      s("A2 OK bye\r\n"),
    ];
    const failure = withImap(scriptedNet([steps]).net, credentials, undefined, async () => null);
    await expect(failure).rejects.toThrow("iCloud Mail refused LOGIN (BAD).");
    await expect(failure).rejects.not.toThrow(echoed);
  });

  test("tries the login name that worked last time first", async () => {
    const account = { ...credentials, email: "remembered@icloud.com" };
    const signIn = (tag: string, user: string, reply: string) => [
      c(`${tag} LOGIN "${user}" "abcd-efgh-ijkl-mnop"`),
      s(`${tag} ${reply}\r\n`),
    ];
    const first = scriptedNet([
      [
        s("* OK [CAPABILITY IMAP4rev1] ready\r\n"),
        ...signIn("A1", "remembered", "NO [AUTHENTICATIONFAILED] Authentication failed."),
        ...signIn("A2", "remembered@icloud.com", "OK [CAPABILITY IMAP4rev1] done"),
        c("A3 LOGOUT"),
        s("A3 OK bye\r\n"),
      ],
    ]);
    await withImap(first.net, account, undefined, async () => null);
    const second = scriptedNet([
      [
        s("* OK [CAPABILITY IMAP4rev1] ready\r\n"),
        ...signIn("A1", "remembered@icloud.com", "OK [CAPABILITY IMAP4rev1] done"),
        c("A2 LOGOUT"),
        s("A2 OK bye\r\n"),
      ],
    ]);
    await withImap(second.net, account, undefined, async () => null);
    expect(second.sockets[0]?.remaining()).toBe(0);
  });

  test("ignores FETCH data for UIDs it did not ask for", async () => {
    const body10 = "Subject: ten\r\n\r\nHello\r\n";
    const steps = signedIn(
      "",
      [
        ...examineInbox,
        c("A3 UID FETCH 10 (UID FLAGS INTERNALDATE RFC822.SIZE)"),
        s(
          '* 1 FETCH (UID 10 FLAGS () INTERNALDATE "05-Jan-2026 10:00:00 +0000" RFC822.SIZE 30)\r\n* 2 FETCH (FLAGS (\\Seen) UID 99)\r\nA3 OK done\r\n',
        ),
        c("A4 UID FETCH 10 (UID BODY.PEEK[])"),
        s(
          `* 1 FETCH (UID 10 BODY[] {${body10.length}}\r\n${body10})\r\n* 2 FETCH (UID 99 FLAGS (\\Seen))\r\nA4 OK done\r\n`,
        ),
      ],
      "A5",
    );
    const { result } = await run(steps, (client) => client.fetch("INBOX", [10], { body: "full" }));
    expect(result.map((message) => [message.uid, message.truncated])).toEqual([[10, false]]);
  });

  test("caps a single body fetch and marks a longer body as truncated", async () => {
    const steps = signedIn(
      "",
      [
        ...examineInbox,
        c("A3 UID FETCH 42 (UID BODY.PEEK[]<0.11>)"),
        s("* 1 FETCH (UID 42 BODY[]<0> {11}\r\n0123456789A)\r\nA3 OK done\r\n"),
        c("A4 UID FETCH 42 (UID BODY.PEEK[]<0.11>)"),
        s(
          "* 2 FETCH (UID 43 BODY[]<0> {3}\r\nnot)\r\n* 1 FETCH (UID 42 BODY[]<0> {5}\r\nshort)\r\nA4 OK done\r\n",
        ),
      ],
      "A5",
    );
    const { result } = await run(steps, async (client) => [
      await client.fetchBody("INBOX", 42, 10),
      await client.fetchBody("INBOX", 42, 10),
    ]);
    expect(result.map((body) => [new TextDecoder().decode(body?.raw), body?.truncated])).toEqual([
      ["0123456789", true],
      ["short", false],
    ]);
  });

  test("searches with a UTF-8 literal and fetches two messages with literals", async () => {
    const steps = signedIn(
      "IDLE",
      [
        ...examineInbox,
        c("A3 UID SEARCH CHARSET UTF-8 SINCE 5-Jan-2026 SUBJECT {5}"),
        s("+ Ready for literal data\r\n"),
        { client: "Café" },
        c(" UNSEEN"),
        s("* SEARCH 42 44 43\r\nA3 OK SEARCH completed\r\n"),
        c("A4 UID FETCH 42,44 (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER]<0.262144>)"),
        s(
          `* 1 FETCH (UID 42 FLAGS (\\Seen) INTERNALDATE "05-Jan-2026 10:00:00 +0100" RFC822.SIZE 2048 BODY[HEADER] {${Buffer.byteLength(header42)}}\r\n${header42})\r\n` +
            `* 3 FETCH (FLAGS () UID 44 RFC822.SIZE 99 INTERNALDATE " 6-Jan-2026 23:59:59 -0800" BODY[HEADER] {${Buffer.byteLength(header44)}}\r\n${header44})\r\n` +
            "* 2 FETCH (FLAGS (\\Seen))\r\nA4 OK FETCH completed\r\n",
        ),
      ],
      "A5",
    );
    const { result } = await run(
      steps,
      async (client) => {
        const uids = await client.search("inbox", {
          since: "2026-01-05",
          subject: "Café",
          seen: false,
        });
        const messages = await client.fetch("INBOX", [44, 42], { body: "headers" });
        return { uids, messages };
      },
      { chunkSize: 7 },
    );
    expect(result.uids).toEqual([42, 43, 44]);
    expect(
      result.messages.map((message) => ({
        ...message,
        raw: new TextDecoder().decode(message.raw ?? new Uint8Array()),
      })),
    ).toEqual([
      {
        uid: 42,
        flags: ["\\Seen"],
        internalDate: "2026-01-05T09:00:00.000Z",
        size: 2048,
        raw: header42,
        truncated: false,
      },
      {
        uid: 44,
        flags: [],
        internalDate: "2026-01-07T07:59:59.000Z",
        size: 99,
        raw: header44,
        truncated: false,
      },
    ]);
  });

  test("fetches full bodies within the size limit and only headers above it", async () => {
    const body42 = `${header42}Hello there\r\n`;
    const steps = signedIn(
      "",
      [
        ...examineInbox,
        c("A3 UID FETCH 42,44 (UID FLAGS INTERNALDATE RFC822.SIZE)"),
        s(
          '* 1 FETCH (UID 42 FLAGS () INTERNALDATE "05-Jan-2026 10:00:00 +0000" RFC822.SIZE 120)\r\n* 3 FETCH (UID 44 FLAGS () INTERNALDATE "05-Jan-2026 10:00:00 +0000" RFC822.SIZE 50000)\r\nA3 OK done\r\n',
        ),
        c("A4 UID FETCH 42 (UID BODY.PEEK[])"),
        s(
          `* 1 FETCH (UID 42 BODY[] {${Buffer.byteLength(body42)}}\r\n${body42})\r\nA4 OK done\r\n`,
        ),
        c("A5 UID FETCH 44 (UID BODY.PEEK[HEADER]<0.262144>)"),
        s(
          `* 3 FETCH (UID 44 BODY[HEADER] {${Buffer.byteLength(header44)}}\r\n${header44})\r\nA5 OK done\r\n`,
        ),
      ],
      "A6",
    );
    const { result } = await run(steps, (client) =>
      client.fetch("INBOX", [42, 44], { body: "full", maxMessageBytes: 1000 }),
    );
    expect(
      result.map((message) => [
        message.uid,
        message.truncated,
        new TextDecoder().decode(message.raw ?? new Uint8Array()),
      ]),
    ).toEqual([
      [42, false, body42],
      [44, true, header44],
    ]);
  });

  test("stores flags after reopening the mailbox for writing", async () => {
    const steps = signedIn(
      "",
      [
        ...examineInbox,
        c("A3 UID SEARCH ALL"),
        s("* SEARCH 42 43\r\nA3 OK done\r\n"),
        c(`A4 SELECT "INBOX"`),
        s(
          "* 3 EXISTS\r\n* OK [UIDVALIDITY 1712345678] ok\r\n* OK [UIDNEXT 45] ok\r\nA4 OK [READ-WRITE] SELECT completed\r\n",
        ),
        c("A5 UID STORE 42:44,50 +FLAGS.SILENT (\\Seen $Important)"),
        s("A5 OK STORE completed\r\n"),
        c("A6 UID STORE 42 -FLAGS.SILENT (\\Flagged)"),
        s("A6 OK STORE completed\r\n"),
      ],
      "A7",
    );
    await run(steps, async (client) => {
      await client.search("INBOX", {});
      await client.addFlags("INBOX", [50, 42, 43, 44], ["\\Seen", "$Important"]);
      await client.removeFlags("INBOX", [42], ["\\Flagged"]);
    });
    await expect(
      run(signedIn("", [], "A2"), (client) => client.addFlags("INBOX", [1], ["bad flag"])),
    ).rejects.toThrow("bad flag is not a valid IMAP flag.");
  });

  test("moves with UID MOVE and reads COPYUID", async () => {
    const steps = signedIn(
      "MOVE UIDPLUS",
      [
        c(`A2 SELECT "INBOX"`),
        s("* OK [UIDVALIDITY 1712345678] ok\r\nA2 OK [READ-WRITE] done\r\n"),
        c(`A3 UID MOVE 42 "Deleted Messages"`),
        s("* OK [COPYUID 1700000000 42 7] Moved\r\n* 1 EXPUNGE\r\nA3 OK Move completed\r\n"),
      ],
      "A4",
    );
    const { result } = await run(steps, (client) => client.move("INBOX", [42], "Deleted Messages"));
    expect(result).toEqual({
      uidValidity: 1700000000,
      uids: [{ from: 42, to: 7 }],
      expunged: true,
    });
  });

  test("falls back to COPY, STORE and UID EXPUNGE without MOVE", async () => {
    const steps = signedIn(
      "UIDPLUS",
      [
        c(`A2 SELECT "INBOX"`),
        s("* OK [UIDVALIDITY 1712345678] ok\r\nA2 OK [READ-WRITE] done\r\n"),
        c(`A3 UID COPY 42:43 "Archive"`),
        s("A3 OK [COPYUID 99 42:43 10:11] Copy completed\r\n"),
        c("A4 UID STORE 42:43 +FLAGS.SILENT (\\Deleted)"),
        s("A4 OK done\r\n"),
        c("A5 UID EXPUNGE 42:43"),
        s("* 1 EXPUNGE\r\n* 1 EXPUNGE\r\nA5 OK done\r\n"),
      ],
      "A6",
    );
    const { result } = await run(steps, (client) => client.move("INBOX", [43, 42], "Archive"));
    expect(result).toEqual({
      uidValidity: 99,
      uids: [
        { from: 42, to: 10 },
        { from: 43, to: 11 },
      ],
      expunged: true,
    });
  });

  test("leaves copied mail flagged as deleted when the server has neither MOVE nor UIDPLUS", async () => {
    const steps = signedIn(
      "",
      [
        c(`A2 SELECT "INBOX"`),
        s("* OK [UIDVALIDITY 1712345678] ok\r\nA2 OK [READ-WRITE] done\r\n"),
        c(`A3 UID COPY 42 "Archive"`),
        s("A3 OK Copy completed\r\n"),
        c("A4 UID STORE 42 +FLAGS.SILENT (\\Deleted)"),
        s("A4 OK done\r\n"),
      ],
      "A5",
    );
    const { result } = await run(steps, (client) => client.move("INBOX", [42], "Archive"));
    expect(result).toEqual({ uidValidity: null, uids: [], expunged: false });
  });

  test("appends after a continuation and reads APPENDUID", async () => {
    const message = "Subject: draft\r\n\r\nHello\r\n";
    const steps = signedIn(
      "UIDPLUS",
      [
        c(`A2 APPEND "Drafts" (\\Draft \\Seen) "23-Dec-2026 10:00:00 +0000" {${message.length}}`),
        s("+ Ready for literal data\r\n"),
        { client: message },
        c(""),
        s("A2 OK [APPENDUID 1700000001 77] APPEND completed\r\n"),
      ],
      "A3",
    );
    const { result } = await run(steps, (client) =>
      client.append("Drafts", new TextEncoder().encode(message), {
        flags: ["\\Draft", "\\Seen"],
        date: new Date("2026-12-23T10:00:00Z"),
      }),
    );
    expect(result).toEqual({ uidValidity: 1700000001, uid: 77 });
  });

  test("uses non-synchronizing literals with LITERAL+", async () => {
    const message = "Subject: sent\r\n\r\nHi\r\n";
    const steps = signedIn(
      "LITERAL+ UIDPLUS",
      [
        c(`A2 APPEND "Sent Messages" (\\Seen) {${message.length}+}`),
        { client: message },
        c(""),
        s("A2 OK APPEND completed\r\n"),
      ],
      "A3",
    );
    const { result } = await run(steps, (client) =>
      client.append("Sent Messages", new TextEncoder().encode(message), { flags: ["\\Seen"] }),
    );
    expect(result).toBeNull();
  });

  test("reports a missing mailbox on APPEND", async () => {
    const steps = signedIn(
      "LITERAL+",
      [
        c(`A2 APPEND "Nope" {1+}`),
        { client: "x" },
        c(""),
        s("A2 NO [TRYCREATE] Mailbox doesn't exist\r\n"),
      ],
      "A3",
    );
    await expect(
      run(steps, (client) => client.append("Nope", new Uint8Array([120]))),
    ).rejects.toThrow('iCloud Mail has no mailbox named "Nope".');
  });

  test("closes the connection when a reply is larger than allowed", async () => {
    const steps = signedIn("", [c(`A2 LIST "" "*"`), s('* LIST () "/" {999999999}\r\n')], "A3");
    const fake = scriptedNet([steps]);
    await expect(
      withImap(fake.net, credentials, undefined, (client) => client.listMailboxes(), {
        maxResponseBytes: 4096,
      }),
    ).rejects.toThrow("iCloud Mail sent more data than allowed for one request");
    expect(fake.sockets[0]?.closed()).toBe(true);

    const flood = signedIn(
      "",
      [c(`A2 LIST "" "*"`), s(`* LIST () "/" "${"x".repeat(6000)}"\r\n`)],
      "A3",
    );
    const second = scriptedNet([flood], { chunkSize: 512 });
    await expect(
      withImap(second.net, credentials, undefined, (client) => client.listMailboxes(), {
        maxResponseBytes: 4096,
      }),
    ).rejects.toThrow("more data than allowed");
  });

  test("a mailbox named like an object property gets no special use", async () => {
    const steps = signedIn(
      "",
      [c(`A2 LIST "" "*"`), s('* LIST (\\HasNoChildren) "/" "constructor"\r\nA2 OK done\r\n')],
      "A3",
    );
    const { result } = await run(steps, (client) => client.listMailboxes());
    expect(result.map((mailbox) => [mailbox.name, mailbox.specialUse])).toEqual([
      ["constructor", null],
    ]);
  });

  test("runs one command at a time when called concurrently", async () => {
    const steps = signedIn(
      "",
      [
        c(`A2 STATUS "INBOX" (MESSAGES UIDNEXT UIDVALIDITY UNSEEN)`),
        s('* STATUS "INBOX" (MESSAGES 3 UIDNEXT 45 UIDVALIDITY 7 UNSEEN 1)\r\nA2 OK done\r\n'),
        c(`A3 STATUS "Sent Messages" (MESSAGES UIDNEXT UIDVALIDITY UNSEEN)`),
        s(
          '* STATUS "Sent Messages" (MESSAGES 9 UIDNEXT 10 UIDVALIDITY 8 UNSEEN 0)\r\nA3 OK done\r\n',
        ),
      ],
      "A4",
    );
    const { result } = await run(steps, (client) =>
      Promise.all([client.status("INBOX"), client.status("Sent Messages")]),
    );
    expect(result.map((status) => [status.name, status.uidNext, status.uidValidity])).toEqual([
      ["INBOX", 45, 7],
      ["Sent Messages", 10, 8],
    ]);
  });
});

describe("search criteria", () => {
  test("quotes ASCII and sends non-ASCII as literals", () => {
    const criteria = searchCriteria({
      uids: "100:*",
      from: 'Ada "the" Count',
      to: "bob@example.com",
      text: "naïve",
      flagged: true,
      before: new Date("2026-02-01T00:00:00Z"),
      messageId: "<m1@example.com>",
    });
    expect(criteria.utf8).toBe(true);
    expect(criteria.parts).toEqual([
      "UID",
      "100:*",
      "BEFORE",
      "1-Feb-2026",
      "FROM",
      '"Ada \\"the\\" Count"',
      "TO",
      '"bob@example.com"',
      "TEXT",
      { literal: new TextEncoder().encode("naïve") },
      "HEADER",
      "Message-ID",
      '"<m1@example.com>"',
      "FLAGGED",
    ]);
    expect(searchCriteria({}).parts).toEqual(["ALL"]);
    expect(() => searchCriteria({ uids: "1 OR 2" })).toThrow("is not a UID range");
  });
});

describe("email IDs and new mail", () => {
  test("encodes and decodes IDs whose mailbox contains colons", () => {
    const id = encodeEmailId({ mailbox: "Work: 2026", uidValidity: 1712345678, uid: 42 });
    expect(id).toBe("Work: 2026:1712345678:42");
    expect(decodeEmailId(id)).toEqual({ mailbox: "Work: 2026", uidValidity: 1712345678, uid: 42 });
    expect(() => decodeEmailId("42")).toThrow("is not an iCloud Mail email ID");
    expect(() => decodeEmailId("INBOX:0:5")).toThrow("is not an iCloud Mail email ID");
  });

  test("rejects an ID from before the mailbox was renumbered", async () => {
    const steps = signedIn("", examineInbox, "A3");
    await expect(run(steps, (client) => openEmail(client, "INBOX:99:42"))).rejects.toThrow(
      "no longer points at an email, because iCloud renumbered the mailbox",
    );
    const ok = await run(signedIn("", examineInbox, "A3"), (client) =>
      openEmail(client, "inbox:1712345678:42"),
    );
    expect(ok.result).toEqual({ mailbox: "INBOX", uidValidity: 1712345678, uid: 42 });
  });

  const statusStep = (uidValidity: number, uidNext: number) => [
    c(`A2 STATUS "INBOX" (MESSAGES UIDNEXT UIDVALIDITY UNSEEN)`),
    s(
      `* STATUS "INBOX" (MESSAGES 10 UIDNEXT ${uidNext} UIDVALIDITY ${uidValidity} UNSEEN 2)\r\nA2 OK done\r\n`,
    ),
  ];

  test("baselines on the first check and after UIDVALIDITY changes", async () => {
    const first = await run(signedIn("", statusStep(1, 50), "A3"), (client) =>
      newMailSince(client, "INBOX", null),
    );
    expect(first.result).toEqual({
      uids: [],
      cursor: { uidValidity: 1, uidNext: 50 },
      rebaselined: false,
    });
    const changed = await run(signedIn("", statusStep(2, 7), "A3"), (client) =>
      newMailSince(client, "INBOX", { uidValidity: 1, uidNext: 50 }),
    );
    expect(changed.result).toEqual({
      uids: [],
      cursor: { uidValidity: 2, uidNext: 7 },
      rebaselined: true,
    });
    const quiet = await run(signedIn("", statusStep(1, 50), "A3"), (client) =>
      newMailSince(client, "INBOX", { uidValidity: 1, uidNext: 50 }),
    );
    expect(quiet.result.uids).toEqual([]);
  });

  test("returns new UIDs and pages through a backlog", async () => {
    const examine = [
      c(`A3 EXAMINE "INBOX"`),
      s("* OK [UIDVALIDITY 1] ok\r\nA3 OK [READ-ONLY] done\r\n"),
      c("A4 UID SEARCH UID 45:*"),
      s("* SEARCH 45 47 49\r\nA4 OK done\r\n"),
    ];
    const all = await run(signedIn("", [...statusStep(1, 50), ...examine], "A5"), (client) =>
      newMailSince(client, "INBOX", { uidValidity: 1, uidNext: 45 }),
    );
    expect(all.result).toEqual({
      uids: [45, 47, 49],
      cursor: { uidValidity: 1, uidNext: 50 },
      rebaselined: false,
    });
    const paged = await run(signedIn("", [...statusStep(1, 50), ...examine], "A5"), (client) =>
      newMailSince(client, "INBOX", { uidValidity: 1, uidNext: 45 }, { limit: 2 }),
    );
    expect(paged.result).toEqual({
      uids: [45, 47],
      cursor: { uidValidity: 1, uidNext: 48 },
      rebaselined: false,
    });
  });

  test("ignores the last message that n:* returns when nothing is new", async () => {
    const steps = signedIn(
      "",
      [
        ...statusStep(1, 46),
        c(`A3 EXAMINE "INBOX"`),
        s("* OK [UIDVALIDITY 1] ok\r\nA3 OK done\r\n"),
        c("A4 UID SEARCH UID 45:*"),
        s("* SEARCH 44\r\nA4 OK done\r\n"),
      ],
      "A5",
    );
    const { result } = await run(steps, (client) =>
      newMailSince(client, "INBOX", { uidValidity: 1, uidNext: 45 }),
    );
    expect(result).toEqual({
      uids: [],
      cursor: { uidValidity: 1, uidNext: 46 },
      rebaselined: false,
    });
  });
});
