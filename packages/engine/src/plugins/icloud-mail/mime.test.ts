import { describe, expect, test } from "bun:test";

import { parseMailDate } from "./dates.ts";
import { buildMessage, quotedPrintable } from "./mime-build.ts";
import {
  decodeEncodedWords,
  htmlToText,
  parseAddressList,
  parseMessage,
  parseParamHeader,
} from "./mime-parse.ts";
import { decodeMailboxName } from "./utf7.ts";

function bytes(text: string) {
  return new Uint8Array(Buffer.from(text, "latin1"));
}

const pdfBytes = new Uint8Array([37, 80, 68, 70, 0, 255, 10, 13]);

const mixed = [
  "Return-Path: <ada@example.com>",
  "From: =?UTF-8?Q?J=C3=BCrgen?= <jurgen@example.de>",
  'To: "Doe, Jane" <jane.doe@icloud.com>, bob@example.com (Bob Smith),',
  "  Friends: carol@example.com, dave@example.com;",
  "Subject: =?UTF-8?B?w4l0w6kgZW4g?=",
  " =?UTF-8?B?ZnJhbsOnYWlz?=",
  "Date: Tue, 1 Jul 2026 10:52:37 +0200 (CEST)",
  "Message-ID: <abc@example.com>",
  "In-Reply-To: <parent@example.com>",
  "References: <root@example.com>\r\n <parent@example.com>",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="outer"',
  "",
  "This is the preamble.",
  "--outer",
  "Content-Type: multipart/alternative; boundary=inner",
  "",
  "--inner",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: 8bit",
  "",
  Buffer.from("Hello Jürgen,\r\nsee attached.", "utf8").toString("latin1"),
  "--inner",
  "Content-Type: text/html; charset=utf-8",
  "",
  "<p>Hello <b>J&uuml;rgen</b>,</p><p>see attached.</p>",
  "--inner--",
  "",
  "--outer",
  'Content-Type: application/pdf; name="report.pdf"',
  "Content-Disposition: attachment; filename=report.pdf",
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from(pdfBytes)
    .toString("base64")
    .replace(/(.{4})/g, "$1\r\n"),
  "--outer--",
  "epilogue",
].join("\r\n");

describe("MIME parsing", () => {
  test("reads multipart/alternative inside mixed with a base64 attachment", () => {
    const parsed = parseMessage(bytes(mixed));
    expect(parsed.subject).toBe("Été en français");
    expect(parsed.from).toEqual([{ name: "Jürgen", address: "jurgen@example.de" }]);
    expect(parsed.to).toEqual([
      { name: "Doe, Jane", address: "jane.doe@icloud.com" },
      { name: "Bob Smith", address: "bob@example.com" },
      { name: "", address: "carol@example.com" },
      { name: "", address: "dave@example.com" },
    ]);
    expect(parsed.messageId).toBe("<abc@example.com>");
    expect(parsed.inReplyTo).toBe("<parent@example.com>");
    expect(parsed.references).toEqual(["<root@example.com>", "<parent@example.com>"]);
    expect(parsed.date).toBe("2026-07-01T08:52:37.000Z");
    expect(parsed.dateRaw).toBe("Tue, 1 Jul 2026 10:52:37 +0200 (CEST)");
    expect(parsed.text).toBe("Hello Jürgen,\r\nsee attached.");
    expect(parsed.html).toBe("<p>Hello <b>J&uuml;rgen</b>,</p><p>see attached.</p>");
    expect(parsed.snippet).toBe("Hello Jürgen, see attached.");
    expect(parsed.attachments).toEqual([
      {
        filename: "report.pdf",
        mimeType: "application/pdf",
        size: pdfBytes.length,
        contentId: null,
        inline: false,
        bytes: pdfBytes,
      },
    ]);
  });

  test("decodes quoted-printable with soft line breaks", () => {
    const parsed = parseMessage(
      bytes(
        [
          "Subject: qp",
          "Content-Type: text/plain; charset=UTF-8",
          "Content-Transfer-Encoding: quoted-printable",
          "",
          "Caf=C3=A9 au lait is a long line that keeps going and going until it is soft=",
          "ly wrapped, with a trailing space=20",
          "and =3D signs.   ",
          "",
        ].join("\r\n"),
      ),
    );
    expect(parsed.text).toBe(
      "Café au lait is a long line that keeps going and going until it is softly wrapped, with a trailing space \r\nand = signs.\r\n",
    );
  });

  test("decodes RFC 2047 words in UTF-8 and ISO-8859-1", () => {
    expect(decodeEncodedWords("=?ISO-8859-1?Q?Caf=E9_cr=E8me?= and more")).toBe(
      "Café crème and more",
    );
    expect(decodeEncodedWords("=?UTF-8?Q?=E6=97=A5?= =?UTF-8?Q?=E6=9C=AC?=")).toBe("日本");
    expect(decodeEncodedWords("=?utf-8*en?B?aGk=?= there")).toBe("hi there");
    expect(decodeEncodedWords("=?x-unknown?Q?abc?=")).toBe("abc");
    expect(decodeEncodedWords("plain =?bad")).toBe("plain =?bad");
  });

  test("reads RFC 2231 filenames", () => {
    const parsed = parseMessage(
      bytes(
        [
          'Content-Type: multipart/mixed; boundary="b"',
          "",
          "--b",
          "Content-Type: text/plain",
          "",
          "body",
          "--b",
          "Content-Type: text/plain; charset=utf-8",
          "Content-Disposition: attachment;",
          " filename*0*=UTF-8''%E6%97%A5%E6%9C%AC;",
          " filename*1*=%E8%AA%9E.txt",
          "",
          "notes",
          "--b",
          "Content-Type: application/pdf",
          "Content-Disposition: attachment; filename*=iso-8859-1'en'r%E9sum%E9.pdf",
          "",
          "%PDF",
          "--b",
          "Content-Type: image/png; name==?UTF-8?Q?=C3=A9t=C3=A9.png?=",
          "Content-ID: <img1@example.com>",
          "Content-Transfer-Encoding: base64",
          "",
          "iVBO",
          "--b--",
        ].join("\r\n"),
      ),
    );
    expect(parsed.text).toBe("body");
    expect(
      parsed.attachments.map((item) => [item.filename, item.mimeType, item.inline, item.contentId]),
    ).toEqual([
      ["日本語.txt", "text/plain", false, null],
      ["résumé.pdf", "application/pdf", false, null],
      ["été.png", "image/png", true, "img1@example.com"],
    ]);
  });

  test("honours a legacy body charset", () => {
    const parsed = parseMessage(
      new Uint8Array([
        ...bytes("Content-Type: text/plain; charset=iso-8859-1\r\n\r\n"),
        0x63,
        0x61,
        0x66,
        0xe9,
      ]),
    );
    expect(parsed.text).toBe("café");
    const unlabeled = parseMessage(
      new Uint8Array([...bytes("Subject: x\r\n\r\n"), 0x63, 0x61, 0x66, 0xe9]),
    );
    expect(unlabeled.text).toBe("café");
  });

  test("degrades on broken input instead of throwing", () => {
    const broken = parseMessage(
      bytes(
        [
          "this line has no colon",
          "Subject: =?UTF-8?B?!!!?=",
          'Content-Type: multipart/mixed; boundary="never-closed"',
          "Content-Transfer-Encoding: base64",
          "",
          "--never-closed",
          "Content-Type: text/plain; charset=made-up",
          "Content-Transfer-Encoding: base64",
          "",
          "SGVsbG8gd29ybGQ*&^%",
          "--never-closed",
          "Content-Type: multipart/alternative",
          "",
          "no boundary parameter",
        ].join("\n"),
      ),
    );
    expect(broken.text).toContain("Hello world");
    expect(broken.text).toContain("no boundary parameter");
    expect(broken.from).toEqual([]);
    expect(broken.date).toBeNull();

    const headersOnly = parseMessage(bytes("Subject: only headers\r\nFrom: a@b.c"));
    expect(headersOnly.subject).toBe("only headers");
    expect(headersOnly.text).toBe("");

    const noise = new Uint8Array(4096);
    for (let index = 0; index < noise.length; index++) noise[index] = (index * 7919) % 256;
    expect(() => parseMessage(noise)).not.toThrow();
    expect(() => parseMessage(new Uint8Array())).not.toThrow();

    let nested = "Content-Type: text/plain\r\n\r\ndeep";
    for (let depth = 0; depth < 60; depth++) {
      nested = `Content-Type: multipart/mixed; boundary="b${depth}"\r\n\r\n--b${depth}\r\n${nested}\r\n--b${depth}--`;
    }
    expect(() => parseMessage(bytes(nested))).not.toThrow();
  });

  test("parses addresses leniently", () => {
    expect(
      parseAddressList(
        'undisclosed-recipients:;, "Quote \\"Me\\"" <q@example.com>, <@route:r@example.com>, junk',
      ),
    ).toEqual([
      { name: 'Quote "Me"', address: "q@example.com" },
      { name: "", address: "r@example.com" },
      { name: "", address: "junk" },
    ]);
  });

  test("turns HTML into text", () => {
    expect(htmlToText("<style>p{}</style><p>One&nbsp;&amp; two</p><br>three &#233;&#x1F600;")).toBe(
      "One & two\n\nthree é😀",
    );
  });

  test("keeps the HTML structure rules on unclosed and nested blocks", () => {
    expect(htmlToText("a <!-- hidden <p>x</p> --> b <!-- never closed <p>gone</p>")).toBe("a b");
    expect(htmlToText("<HEAD><Title>t</TITLE></head>body <style>p{}")).toBe("body p{}");
    expect(htmlToText("<head><title>t</title><body>Hello")).toBe("Hello");
    expect(htmlToText("1 < 2 <b>bold</b>")).toBe("1 < 2 bold");
  });

  test("strips trailing blanks per line in quoted-printable without touching inner ones", () => {
    const message = bytes(
      "Content-Transfer-Encoding: quoted-printable\r\n\r\na  b \t\r\nc=20 \nd \r e  ",
    );
    expect(parseMessage(message).text).toBe("a  b\r\nc \nd \r e");
  });

  const megabyte = 1024 * 1024;
  const slowMs = 3000;
  const hostile: [string, () => unknown][] = [
    [
      "quoted-printable spaces not at a line end",
      () =>
        parseMessage(
          bytes(`Content-Transfer-Encoding: quoted-printable\r\n\r\nx${" ".repeat(megabyte)}x`),
        ),
    ],
    ["unclosed tags", () => htmlToText("<".repeat(megabyte))],
    ["unclosed tags with text", () => htmlToText("<a ".repeat(megabyte / 3))],
    ["unclosed comments", () => htmlToText("<!--".repeat(megabyte / 4))],
    ["unclosed style blocks", () => htmlToText("<style>".repeat(megabyte / 7))],
    ["unclosed head and script blocks", () => htmlToText("<head><script>".repeat(megabyte / 14))],
    ["unclosed line breaks", () => htmlToText(`<br${" ".repeat(megabyte)}`)],
    ["unterminated entities", () => htmlToText(`&${"a".repeat(megabyte)}`)],
    ["long whitespace runs", () => htmlToText(`${" ".repeat(megabyte)}\n${" ".repeat(megabyte)}`)],
    [
      "an HTML-only message",
      () =>
        parseMessage(
          bytes(`Content-Type: text/html\r\n\r\n${"<!--<style><".repeat(megabyte / 12)}`),
        ),
    ],
    ["unclosed encoded words", () => decodeEncodedWords("=?a?q?".repeat(megabyte / 6))],
    ["encoded word starts", () => decodeEncodedWords(`=?${"a".repeat(megabyte)}`)],
    ["angle brackets in addresses", () => parseAddressList("<".repeat(megabyte))],
    [
      "angle addresses followed by text",
      () => parseAddressList(`<a>${" ".repeat(megabyte)}x`.repeat(2)),
    ],
    ["quotes and comments in addresses", () => parseAddressList('"("'.repeat(megabyte / 3))],
    ["parameters", () => parseParamHeader(`a; ${"b*".repeat(megabyte / 2)}=1`)],
    ["parameter pieces", () => parseParamHeader(`a; ${"n*1*=%41;".repeat(megabyte / 9)}`)],
    ["message IDs", () => parseMessage(bytes(`Message-ID: ${"<".repeat(megabyte)}\r\n\r\n`))],
    [
      "folded headers",
      () => parseMessage(bytes(`Subject: x\r\n${" a\r\n".repeat(megabyte / 4)}\r\n`)),
    ],
    ["date comments", () => parseMailDate("(".repeat(megabyte))],
    [
      "a huge boundary",
      () =>
        parseMessage(
          bytes(
            `Content-Type: multipart/mixed; boundary="${"a".repeat(megabyte / 4)}"\r\n\r\n${"a".repeat(megabyte)}`,
          ),
        ),
    ],
    ["mailbox names", () => decodeMailboxName("&".repeat(megabyte))],
  ];

  for (const [name, run] of hostile) {
    test(`stays linear on hostile input: ${name}`, () => {
      const started = performance.now();
      run();
      expect(performance.now() - started).toBeLessThan(slowMs);
    });
  }

  test("parses mail dates", () => {
    expect(parseMailDate("1 Jan 26 00:00 GMT")).toBe("2026-01-01T00:00:00.000Z");
    expect(parseMailDate("Wed, 23 Dec 2026 09:05:00 -0500")).toBe("2026-12-23T14:05:00.000Z");
    expect(parseMailDate("nonsense")).toBeNull();
  });
});

describe("MIME building", () => {
  test("wraps quoted-printable lines without splitting escapes", () => {
    const encoded = quotedPrintable(`${"é".repeat(40)}\nshort line \n.dot`);
    for (const line of encoded.split("\r\n")) expect(line.length).toBeLessThanOrEqual(76);
    expect(encoded).toContain("short line=20\r\n.dot");
  });

  test("builds a message that parses back", () => {
    const image = new Uint8Array([137, 80, 78, 71]);
    const built = buildMessage({
      from: { name: "Jane Doe", email: "jane.doe@icloud.com" },
      to: [
        { name: "Jürgen", email: "jurgen@example.de" },
        { name: "", email: "bob@example.com" },
      ],
      cc: [{ name: "", email: "bob@example.com" }],
      bcc: [{ name: "", email: "secret@example.com" }],
      subject: "Résumé attached",
      text: `Hi,\nthe report is attached. ${"long ".repeat(30)}`,
      html: '<p>Hi,</p><p>the report is attached.</p><img src="cid:logo@chainos">',
      attachments: [
        { filename: "résumé.pdf", mimeType: "application/pdf", bytes: pdfBytes },
        {
          filename: "logo.png",
          mimeType: "image/png",
          bytes: image,
          contentId: "logo@chainos",
          inline: true,
        },
      ],
      inReplyTo: "<parent@example.com>",
      references: ["<root@example.com>", "<parent@example.com>"],
      date: new Date("2026-12-23T10:00:00Z"),
    });
    const raw = new TextDecoder().decode(built.bytes);
    expect(raw).toContain("Date: Wed, 23 Dec 2026 10:00:00 +0000\r\n");
    expect(raw).not.toContain("secret@example.com");
    expect(raw).not.toMatch(/[^\r]\n/);
    expect(built.messageId).toMatch(/^<[0-9a-f-]{36}@icloud\.com>$/);
    expect(built.recipients).toEqual([
      "jurgen@example.de",
      "bob@example.com",
      "secret@example.com",
    ]);
    const parsed = parseMessage(built.bytes);
    expect(parsed.subject).toBe("Résumé attached");
    expect(parsed.messageId).toBe(built.messageId);
    expect(parsed.from).toEqual([{ name: "Jane Doe", address: "jane.doe@icloud.com" }]);
    expect(parsed.to).toEqual([
      { name: "Jürgen", address: "jurgen@example.de" },
      { name: "", address: "bob@example.com" },
    ]);
    expect(parsed.inReplyTo).toBe("<parent@example.com>");
    expect(parsed.references).toEqual(["<root@example.com>", "<parent@example.com>"]);
    expect(parsed.text).toBe(`Hi,\r\nthe report is attached. ${"long ".repeat(30)}`);
    expect(parsed.html).toBe(
      '<p>Hi,</p><p>the report is attached.</p><img src="cid:logo@chainos">',
    );
    expect(
      parsed.attachments.map((item) => [item.filename, item.inline, item.contentId, item.bytes]),
    ).toEqual([
      ["logo.png", true, "logo@chainos", image],
      ["résumé.pdf", false, null, pdfBytes],
    ]);
    const withBcc = new TextDecoder().decode(
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [],
        bcc: [{ name: "", email: "s@x.com" }],
        subject: "",
        includeBcc: true,
      }).bytes,
    );
    expect(withBcc).toContain("Bcc: s@x.com\r\n");
  });

  test("folds every header line to at most 78 characters and parses back", () => {
    const subject = `${"Quarterly planning update ".repeat(12)}${"x".repeat(150)}`;
    const references = Array.from(
      { length: 30 },
      (_, index) => `<ref-${index}.thread@example.com>`,
    );
    const cjkName = `${"報告書".repeat(40)}.pdf`;
    const asciiName = `${"long-file-name-".repeat(30)}.txt`;
    const longName = `${"Very Long Display Name ".repeat(10)}${"y".repeat(120)}`;
    const built = buildMessage({
      from: { name: "Jane Doe", email: "jane.doe@icloud.com" },
      to: [
        { name: longName, email: "ada@example.com" },
        { name: "Smith, John (Sales)", email: "john@example.com" },
      ],
      subject,
      text: "Hi",
      attachments: [
        { filename: cjkName, mimeType: "application/pdf", bytes: pdfBytes },
        { filename: asciiName, mimeType: "text/plain", bytes: pdfBytes },
      ],
      inReplyTo: "<ref-29.thread@example.com>",
      references,
    });
    const raw = new TextDecoder().decode(built.bytes);
    const head = raw.slice(0, raw.indexOf("\r\n\r\n"));
    for (const line of raw.split("\r\n")) expect(line.length).toBeLessThanOrEqual(78);
    for (const line of head.split("\r\n").slice(1)) expect(line).toMatch(/^([ \t]\S|[\w-]+:)/);
    const parsed = parseMessage(built.bytes);
    expect(parsed.subject).toBe(subject);
    expect(parsed.to).toEqual([
      { name: longName, address: "ada@example.com" },
      { name: "Smith, John (Sales)", address: "john@example.com" },
    ]);
    expect(parsed.inReplyTo).toBe("<ref-29.thread@example.com>");
    expect(parsed.references).toEqual([references[0] as string, ...references.slice(11)]);
    expect(parsed.attachments.map((item) => item.filename)).toEqual([cjkName, asciiName]);
    expect(raw).toContain("filename*0*=UTF-8''%E5%A0%B1");
    expect(raw).toContain('name="=?UTF-8?B?');
  });

  test("threads only with well-formed message IDs", () => {
    const raw = new TextDecoder().decode(
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [{ name: "", email: "b@example.com" }],
        subject: "Re: x",
        inReplyTo: "parent@example.com",
        references: ["<good@example.com>", "<caf\u00e9@example.com>", "raw value", "<a b>"],
      }).bytes,
    );
    expect(raw).not.toContain("In-Reply-To");
    expect(raw).toContain("References: <good@example.com>\r\n");
    expect(raw).not.toMatch(/\P{ASCII}/u);
    expect(() =>
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [{ name: "", email: `${"x".repeat(300)}@example.com` }],
        subject: "x",
      }),
    ).toThrow("is not an email address");
  });

  test("makes a text part from HTML-only messages and rejects header injection", () => {
    const parsed = parseMessage(
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [],
        subject: "x",
        html: "<p>Only <b>html</b></p>",
      }).bytes,
    );
    expect(parsed.text).toBe("Only html");
    expect(() =>
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [],
        subject: "x\r\nBcc: evil@example.com",
      }),
    ).toThrow("The subject cannot contain line breaks.");
  });

  test("keeps decoded header values on one line", () => {
    const word = `=?UTF-8?B?${Buffer.from("Hi\r\nBcc: x@example.com\0").toString("base64")}?=`;
    const parsed = parseMessage(
      bytes(
        `From: ${word} <ada@example.com>\r\nSubject: ${word}\r\nMessage-ID: a\rb\r\nContent-Disposition: attachment; filename*=UTF-8''a%0D%0Ab.txt\r\n\r\nbody`,
      ),
    );
    expect(parsed.subject).toBe("Hi Bcc: x@example.com ");
    expect(parsed.from[0]?.name).toBe("Hi Bcc: x@example.com");
    expect(parsed.messageId).toBe("a b");
    expect(parsed.attachments[0]?.filename).toBe("a b.txt");
  });

  test("leaves entities named like object properties alone", () => {
    expect(htmlToText("&constructor; &amp; &toString;")).toBe("&constructor; & &toString;");
  });

  test("refuses control characters in addresses", () => {
    expect(() =>
      buildMessage({
        from: { name: "", email: "a@icloud.com" },
        to: [{ name: "", email: "b\0@example.com" }],
        subject: "x",
      }),
    ).toThrow("is not an email address");
  });
});
