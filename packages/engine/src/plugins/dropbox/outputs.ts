import { out } from "../output.ts";

const fileId = "id:a4ayc_80_OEAAAAAAAAAXw";

const fileOutputFields = {
  id: out.nullable(out.string("The Dropbox id of the file or folder.", fileId)),
  name: out.nullable(out.string("The name of the file or folder.", "report.pdf")),
  type: out.string("What it is: file, folder or deleted.", "file"),
  isFolder: out.boolean("Whether this is a folder."),
  path: out.nullable(out.string("The path in the Dropbox.", "/Reports/report.pdf")),
  pathLower: out.nullable(out.string("The path in lower case.", "/reports/report.pdf")),
  parentPath: out.nullable(out.string("The path of the folder that holds it.", "/Reports")),
  size: out.nullable(out.number("The size in bytes. Empty for folders.", 48213)),
  rev: out.nullable(out.string("The revision of the file content.", "015f9a2c3b4d5e0000000123456")),
  contentHash: out.nullable(out.string("A hash of the content, which changes when the file does.")),
  clientModified: out.nullable(
    out.string(
      "When the file was last changed on a device, as an ISO date.",
      "2026-01-15T09:30:00Z",
    ),
  ),
  serverModified: out.nullable(
    out.string("When Dropbox last saved the file, as an ISO date.", "2026-01-15T09:30:05Z"),
  ),
  isDownloadable: out.boolean("Whether Download File can fetch it without exporting it."),
};

export const fileOutput = out.object(fileOutputFields, "The file or folder in Dropbox.");

export const filesOutput = out.object(
  {
    files: out.list(
      out.object(fileOutputFields, "One file or folder."),
      "The files and folders that were found.",
    ),
    count: out.number("How many were returned.", 10),
    hasMore: out.boolean("Whether there are more than were returned."),
  },
  "The files and folders that were found.",
);

export const changesOutput = out.object(
  {
    changes: out.list(
      out.object(fileOutputFields, "One file or folder that was added, changed or deleted."),
      "What changed since the last run of this node.",
    ),
    count: out.number("How many changes were returned.", 2),
    hasMore: out.boolean("Whether more changes are waiting for the next run."),
    started: out.boolean("True on the first run, when the node starts watching."),
  },
  "The changes since the last run.",
);

export const changeEventOutput = out.object(
  {
    accounts: out.list(
      out.string("The id of a Dropbox account.", "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc"),
      "The Dropbox accounts that have changes.",
    ),
    count: out.number("How many accounts have changes.", 1),
    payload: out.record("The notification as Dropbox sent it."),
  },
  "The notification that something changed.",
);

const downloadFields = {
  id: out.nullable(out.string("The Dropbox id of the file.", fileId)),
  name: out.string("The name of the downloaded file.", "report.pdf"),
  path: out.nullable(out.string("The path of the file in the Dropbox.", "/Reports/report.pdf")),
  mimeType: out.string("The media type, worked out from the file name.", "application/pdf"),
  size: out.number("The size of the downloaded content in bytes.", 48213),
};

export function downloadOutput(config: { returnAs: "file" | "text" }) {
  return config.returnAs === "text"
    ? out.object(
        { ...downloadFields, text: out.string("The content of the file as text.") },
        "The downloaded file as text.",
      )
    : out.object(
        { ...downloadFields, file: out.file("The downloaded file, ready to pass to other nodes.") },
        "The downloaded file.",
      );
}

const linkFields = {
  url: out.nullable(
    out.string(
      "The shared link.",
      "https://www.dropbox.com/scl/fi/a1b2c3d4e5/report.pdf?rlkey=k9x8y7z6&dl=0",
    ),
  ),
  directUrl: out.nullable(
    out.string(
      "The same link, set to download the file instead of showing a preview.",
      "https://www.dropbox.com/scl/fi/a1b2c3d4e5/report.pdf?rlkey=k9x8y7z6&dl=1",
    ),
  ),
  id: out.nullable(out.string("The Dropbox id of the file or folder.", fileId)),
  name: out.nullable(out.string("The name of the file or folder.", "report.pdf")),
  path: out.nullable(out.string("The path in lower case.", "/reports/report.pdf")),
  isFolder: out.boolean("Whether the link is to a folder."),
  visibility: out.nullable(
    out.string("Who can open the link, such as public or team_only.", "public"),
  ),
  expires: out.nullable(out.string("When the link stops working, as an ISO date.")),
};

const createdLinkOutput = out.object(
  {
    ...linkFields,
    created: out.boolean("False when the file already had a link, which is returned as it is."),
  },
  "The shared link of the file or folder.",
);

const linksOutput = out.object(
  {
    links: out.list(out.object(linkFields, "One shared link."), "The shared links."),
    count: out.number("How many links were returned.", 2),
    hasMore: out.boolean("Whether there are more links than were returned."),
  },
  "The shared links.",
);

const removedLinkOutput = out.object(
  {
    removed: out.boolean("Always true once the link is removed."),
    url: out.string("The link that was removed."),
  },
  "The link that was removed.",
);

export function shareOutput(config: { action: "create" | "list" | "remove" }) {
  if (config.action === "list") return linksOutput;
  return config.action === "remove" ? removedLinkOutput : createdLinkOutput;
}

export const temporaryLinkOutput = out.object(
  {
    link: out.string(
      "A direct link to the content that works for four hours.",
      "https://uc0a1b2c3d4e5f6.dl.dropboxusercontent.com/cd/0/get/AbCdEfGh/file",
    ),
    file: out.object(fileOutputFields, "The file the link is for."),
  },
  "A temporary link to the file.",
);

export const savedUrlOutput = out.object(
  {
    completed: out.boolean("Whether Dropbox finished saving the file while the node waited."),
    jobId: out.nullable(out.string("The id of the save job, when it took more than a moment.")),
    file: out.nullable(out.object(fileOutputFields, "The saved file, once it is complete.")),
  },
  "The file Dropbox saved from the URL.",
);

export const accountOutput = out.object(
  {
    accountId: out.nullable(
      out.string("The id of the Dropbox account.", "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc"),
    ),
    name: out.nullable(out.string("The name on the account.", "Jane Doe")),
    email: out.nullable(out.string("The email address of the account.", "jane.doe@example.com")),
    country: out.nullable(out.string("The two-letter country of the account.", "US")),
    accountType: out.nullable(out.string("The plan: basic, pro or business.", "basic")),
    usedBytes: out.nullable(out.number("How much storage is used, in bytes.", 1288490188)),
    allocatedBytes: out.nullable(
      out.number("How much storage the account has, in bytes.", 2147483648),
    ),
    usedPercent: out.nullable(out.number("How full the storage is, from 0 to 100.", 60)),
  },
  "The Dropbox account and its storage.",
);
