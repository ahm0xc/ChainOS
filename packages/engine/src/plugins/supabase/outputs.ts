import { out } from "../output.ts";

const row = out.record("One row, with a field for each column.");

export const rowsOutput = out.object(
  {
    rows: out.list(row, "The rows."),
    count: out.number("How many rows came back.", 2),
  },
  "The rows Supabase returned.",
);

export const singleRowOutput = out.object(
  {
    found: out.boolean("Whether a row matched."),
    row: out.nullable(out.record("The first matching row, or null.")),
  },
  "The first matching row.",
);

export const rpcOutput = out.object(
  { result: out.unknown("Whatever the database function returned.") },
  "The function result.",
);

export const uploadOutput = out.object(
  {
    bucket: out.string("The bucket the file is in.", "avatars"),
    path: out.string("The path of the file in the bucket.", "users/ada.png"),
    id: out.nullable(out.string("The ID of the stored object.")),
    size: out.number("The size in bytes.", 2048),
    mimeType: out.string("The content type that was saved.", "image/png"),
  },
  "The uploaded file.",
);

export const downloadOutput = out.object(
  {
    bucket: out.string("The bucket the file came from.", "avatars"),
    path: out.string("The path of the file in the bucket.", "users/ada.png"),
    file: out.file("The downloaded file."),
  },
  "The downloaded file.",
);

export const signedUrlOutput = out.object(
  {
    url: out.string("A link that works without a key until it expires."),
    expiresIn: out.number("How many seconds the link works for.", 3600),
  },
  "The signed link.",
);

export const fileListOutput = out.object(
  {
    files: out.list(
      out.object(
        {
          name: out.string("The name inside the folder.", "ada.png"),
          path: out.string("The full path in the bucket.", "users/ada.png"),
          isFolder: out.boolean("Whether this is a folder."),
          id: out.nullable(out.string("The object ID. Folders have none.")),
          size: out.nullable(out.number("The size in bytes.", 2048)),
          mimeType: out.nullable(out.string("The content type.", "image/png")),
          createdAt: out.nullable(out.string("When it was created, as an ISO date.")),
          updatedAt: out.nullable(out.string("When it last changed, as an ISO date.")),
        },
        "One file or folder.",
      ),
      "The files and folders.",
    ),
    count: out.number("How many came back.", 1),
  },
  "The files under the folder.",
);

export const deletedFileOutput = out.object(
  {
    deleted: out.boolean("False when there was no file at that path."),
    bucket: out.string("The bucket.", "avatars"),
    path: out.string("The path that was deleted.", "users/ada.png"),
  },
  "The result of the deletion.",
);

const userFields = {
  id: out.string("The user's ID."),
  email: out.nullable(out.string("The email address.", "ada@example.com")),
  phone: out.nullable(out.string("The phone number.")),
  role: out.nullable(out.string("The database role.", "authenticated")),
  userMetadata: out.record("The data saved in user_metadata."),
  appMetadata: out.record("The data saved in app_metadata."),
  emailConfirmedAt: out.nullable(out.string("When the email was confirmed.")),
  lastSignInAt: out.nullable(out.string("When the user last signed in.")),
  createdAt: out.nullable(out.string("When the user was created.")),
  updatedAt: out.nullable(out.string("When the user last changed.")),
};

export const userOutput = out.object(userFields, "The user.");

export const userListOutput = out.object(
  {
    users: out.list(out.object(userFields, "One user."), "The users."),
    count: out.number("How many users are on this page.", 1),
    page: out.number("The page, starting from 1.", 1),
    total: out.nullable(out.number("How many users there are in total.", 42)),
  },
  "One page of users.",
);

export const deletedUserOutput = out.object(
  {
    deleted: out.boolean("Always true."),
    id: out.string("The ID of the deleted user."),
  },
  "The deleted user.",
);

export const functionOutput = out.object(
  {
    status: out.number("The HTTP status the function answered with.", 200),
    body: out.unknown("The response body, parsed when it is JSON."),
  },
  "The function's answer.",
);

export const changeOutput = out.object(
  {
    type: out.string("INSERT, UPDATE or DELETE.", "INSERT"),
    table: out.string("The table that changed.", "orders"),
    schema: out.string("The schema of the table.", "public"),
    record: out.nullable(out.record("The row after the change. Null for DELETE.")),
    old_record: out.nullable(out.record("The row before the change. Null for INSERT.")),
  },
  "The database change.",
);

export const newRowOutput = out.record("The new row, with a field for each column.");
