import { out } from "../output.ts";

const fileId = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs";

const fileOutputFields = {
  id: out.nullable(out.string("The Drive ID of the file or folder.", fileId)),
  name: out.nullable(out.string("The name of the file or folder.", "report.pdf")),
  mimeType: out.nullable(out.string("The media type of the file.", "application/pdf")),
  isFolder: out.boolean("Whether this is a folder."),
  size: out.nullable(out.number("The size in bytes. Empty for folders and Google files.", 48213)),
  parents: out.list(
    out.string("The ID of a folder.", "0B4kPq7XyZ2aVUk9PVA"),
    "The IDs of the folders that hold it.",
  ),
  trashed: out.boolean("Whether it is in the Trash."),
  starred: out.boolean("Whether it is starred."),
  shared: out.boolean("Whether it is shared with anyone."),
  driveId: out.nullable(out.string("The ID of the shared drive it is in, if any.")),
  owners: out.list(
    out.string("The email address of an owner.", "ada@example.com"),
    "The email addresses of the owners.",
  ),
  createdTime: out.nullable(
    out.string("When it was created, as an ISO date.", "2026-01-15T09:30:00.000Z"),
  ),
  modifiedTime: out.nullable(
    out.string("When it was last changed, as an ISO date.", "2026-01-15T09:30:00.000Z"),
  ),
  webViewLink: out.nullable(
    out.string(
      "A link that opens it in the browser.",
      `https://drive.google.com/file/d/${fileId}/view`,
    ),
  ),
  md5Checksum: out.nullable(out.string("The MD5 checksum of the content, when Drive has one.")),
};

export const fileOutput = out.object(fileOutputFields, "The file or folder in Google Drive.");

export const searchOutput = out.object(
  {
    files: out.list(
      out.object(fileOutputFields, "One file or folder."),
      "The files and folders that were found, most recently changed first.",
    ),
    count: out.number("How many files were returned.", 10),
    hasMore: out.boolean("Whether more files match than were returned."),
  },
  "The files that match the search.",
);

const downloadFields = {
  id: out.string("The Drive ID of the file.", fileId),
  name: out.string(
    "The name of the downloaded file, with the export extension added.",
    "report.pdf",
  ),
  mimeType: out.string("The media type of the downloaded content.", "application/pdf"),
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

const permissionFields = {
  id: out.nullable(out.string("The ID of this access entry.", "anyoneWithLink")),
  type: out.nullable(out.string("Who has the access: user, group, domain or anyone.", "user")),
  role: out.nullable(
    out.string("What they can do, such as reader, commenter or writer.", "reader"),
  ),
  emailAddress: out.nullable(
    out.string("The email address of the person or group.", "ada@example.com"),
  ),
  displayName: out.nullable(out.string("The name of the person or group.", "Ada Lovelace")),
  domain: out.nullable(out.string("The domain the access is for, if any.", "example.com")),
};

const grantedOutput = out.object(
  {
    ...permissionFields,
    link: out.nullable(
      out.string(
        "A link that opens the file in the browser.",
        `https://drive.google.com/file/d/${fileId}/view`,
      ),
    ),
  },
  "The access that was added.",
);

const permissionsOutput = out.object(
  {
    permissions: out.list(
      out.object(permissionFields, "One person, group or link that has access."),
      "Everyone who has access to the file.",
    ),
    count: out.number("How many access entries there are.", 3),
  },
  "Who has access to the file.",
);

const removedOutput = out.object(
  {
    removed: out.boolean("Always true once the access is removed."),
    permissionId: out.string("The ID of the access entry that was removed.", "anyoneWithLink"),
  },
  "The access that was removed.",
);

export function shareOutput(config: { action: "add_user" | "add_link" | "list" | "remove" }) {
  if (config.action === "list") return permissionsOutput;
  return config.action === "remove" ? removedOutput : grantedOutput;
}
