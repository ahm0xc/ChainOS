import type { JsonValue } from "../../graph.ts";
import { folderMimeType } from "./files.ts";

const folderId = "1hT9wXyZaBcDeFgHiJkLmNoPqRsTuVwXy";
const pdfId = "1Zq3vR8kLmN0pXy7TbC2dWfGhJ4sUeA9o";
const csvId = "1Kp4sT7uVwXyZ0aBcDeFgHiJkLmNoPqRs";
const copyId = "1Rm6nO9pQrStUvWxYzAbCdEfGhIjKlMnO";
const sheetId = "1Fb2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4aB5c";
const owner = "jane.doe@example.com";
const createdTime = "2026-01-15T09:30:00.000Z";
const modifiedTime = "2026-01-15T09:30:00.000Z";
const changedTime = "2026-01-16T14:05:12.000Z";
const budgetCsv = "Category,Amount\nHosting,120\nMarketing,450\nSalaries,9800\n";

function fileLinkOf(id: string) {
  return `https://drive.google.com/file/d/${id}/view?usp=drivesdk`;
}

const pdf = {
  id: pdfId,
  name: "invoice-2026-001.pdf",
  mimeType: "application/pdf",
  isFolder: false,
  size: 48213,
  parents: [folderId],
  trashed: false,
  starred: false,
  shared: false,
  driveId: null,
  owners: [owner],
  createdTime,
  modifiedTime,
  webViewLink: fileLinkOf(pdfId),
  md5Checksum: "9e107d9d372bb6826bd81d3542a419d6",
} satisfies JsonValue;

const csv = {
  ...pdf,
  id: csvId,
  name: "report-2026-01.csv",
  mimeType: "text/csv",
  size: 1532,
  webViewLink: fileLinkOf(csvId),
  md5Checksum: "e4d909c290d0fb1ca068ffaddf22cbd0",
} satisfies JsonValue;

const folder = {
  id: folderId,
  name: "Invoices 2026",
  mimeType: folderMimeType,
  isFolder: true,
  size: null,
  parents: ["0AFk2ZpXyAbCdUk9PVA"],
  trashed: false,
  starred: false,
  shared: false,
  driveId: null,
  owners: [owner],
  createdTime: "2026-01-02T08:00:00.000Z",
  modifiedTime: "2026-01-15T09:30:00.000Z",
  webViewLink: `https://drive.google.com/drive/folders/${folderId}`,
  md5Checksum: null,
} satisfies JsonValue;

const download = { id: sheetId, name: "Q1 Budget.csv", mimeType: "text/csv" };

const ownerPermission = {
  id: "06872424296946837063",
  type: "user",
  role: "owner",
  emailAddress: owner,
  displayName: "Jane Doe",
  domain: null,
};

const readerPermission = {
  id: "13579246801357924680",
  type: "user",
  role: "reader",
  emailAddress: "john.smith@example.com",
  displayName: "John Smith",
  domain: null,
};

const linkPermission = {
  id: "anyoneWithLink",
  type: "anyone",
  role: "reader",
  emailAddress: null,
  displayName: null,
  domain: null,
};

export const driveSamples = {
  search_files: { files: [pdf, csv, folder], count: 3, hasMore: false } satisfies JsonValue,
  get_file: pdf,
  download_file: (config: { returnAs: "file" | "text" }): JsonValue => {
    const size = Buffer.byteLength(budgetCsv);
    return config.returnAs === "text"
      ? { ...download, size, text: budgetCsv }
      : {
          ...download,
          size,
          file: {
            name: download.name,
            mimeType: download.mimeType,
            size,
            base64: Buffer.from(budgetCsv).toString("base64"),
          },
        };
  },
  create_file: csv,
  update_file_content: { ...csv, size: 1874, modifiedTime: changedTime } satisfies JsonValue,
  create_folder: folder,
  copy_file: {
    ...pdf,
    id: copyId,
    name: `Copy of ${pdf.name}`,
    createdTime: changedTime,
    modifiedTime: changedTime,
    webViewLink: fileLinkOf(copyId),
  } satisfies JsonValue,
  update_file: {
    ...pdf,
    name: "invoice-2026-001-paid.pdf",
    modifiedTime: changedTime,
  } satisfies JsonValue,
  share_file: (config: { action: "add_user" | "add_link" | "list" | "remove" }): JsonValue => {
    if (config.action === "list") {
      return { permissions: [ownerPermission, readerPermission, linkPermission], count: 3 };
    }
    if (config.action === "remove") return { removed: true, permissionId: linkPermission.id };
    const permission = config.action === "add_link" ? linkPermission : readerPermission;
    return { ...permission, link: fileLinkOf(pdfId) };
  },
};
