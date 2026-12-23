import type { JsonValue } from "../../graph.ts";

const accountId = "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc";
const reportCsv = "Category,Amount\nHosting,120\nMarketing,450\nSalaries,9800\n";

const pdf = {
  id: "id:a4ayc_80_OEAAAAAAAAAXw",
  name: "invoice-2026-001.pdf",
  type: "file",
  isFolder: false,
  path: "/Invoices/invoice-2026-001.pdf",
  pathLower: "/invoices/invoice-2026-001.pdf",
  parentPath: "/Invoices",
  size: 48213,
  rev: "015f9a2c3b4d5e0000000123456",
  contentHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  clientModified: "2026-01-15T09:30:00Z",
  serverModified: "2026-01-15T09:30:05Z",
  isDownloadable: true,
} satisfies JsonValue;

const csv = {
  ...pdf,
  id: "id:a4ayc_80_OEAAAAAAAAAYa",
  name: "report-2026-01.csv",
  path: "/Reports/report-2026-01.csv",
  pathLower: "/reports/report-2026-01.csv",
  parentPath: "/Reports",
  size: Buffer.byteLength(reportCsv),
  rev: "015f9a2c3b4d5e0000000123789",
} satisfies JsonValue;

const folder = {
  id: "id:a4ayc_80_OEAAAAAAAAAZb",
  name: "Invoices",
  type: "folder",
  isFolder: true,
  path: "/Invoices",
  pathLower: "/invoices",
  parentPath: "/",
  size: null,
  rev: null,
  contentHash: null,
  clientModified: null,
  serverModified: null,
  isDownloadable: false,
} satisfies JsonValue;

const deleted = {
  ...folder,
  id: null,
  name: "draft.docx",
  type: "deleted",
  isFolder: false,
  path: "/Invoices/draft.docx",
  pathLower: "/invoices/draft.docx",
  parentPath: "/Invoices",
} satisfies JsonValue;

const link = {
  url: "https://www.dropbox.com/scl/fi/a1b2c3d4e5/invoice-2026-001.pdf?rlkey=k9x8y7z6&dl=0",
  directUrl: "https://www.dropbox.com/scl/fi/a1b2c3d4e5/invoice-2026-001.pdf?rlkey=k9x8y7z6&dl=1",
  id: pdf.id,
  name: pdf.name,
  path: pdf.pathLower,
  isFolder: false,
  visibility: "public",
  expires: null,
} satisfies JsonValue;

const download = {
  id: csv.id,
  name: csv.name,
  path: csv.path,
  mimeType: "text/csv",
  size: csv.size,
};

export const dropboxSamples = {
  files_changed: {
    accounts: [accountId],
    count: 1,
    payload: { list_folder: { accounts: [accountId] }, delta: { users: [12345678] } },
  } satisfies JsonValue,
  list_changes: (config: { include: "files" | "files_folders" | "all" }): JsonValue => {
    const changes = config.include === "all" ? [pdf, csv, deleted] : [pdf, csv];
    return { changes, count: changes.length, hasMore: false, started: false };
  },
  list_folder: { files: [folder, pdf, csv], count: 3, hasMore: false } satisfies JsonValue,
  search_files: { files: [pdf], count: 1, hasMore: false } satisfies JsonValue,
  get_file: pdf,
  download_file: (config: { returnAs: "file" | "text" }): JsonValue =>
    config.returnAs === "text"
      ? { ...download, text: reportCsv }
      : {
          ...download,
          file: {
            name: download.name,
            mimeType: download.mimeType,
            size: download.size,
            base64: Buffer.from(reportCsv).toString("base64"),
          },
        },
  upload_file: csv,
  create_folder: folder,
  copy_file: {
    ...pdf,
    id: "id:a4ayc_80_OEAAAAAAAAAbc",
    name: "invoice-2026-001 (1).pdf",
    path: "/Invoices/invoice-2026-001 (1).pdf",
    pathLower: "/invoices/invoice-2026-001 (1).pdf",
  } satisfies JsonValue,
  move_file: {
    ...pdf,
    path: "/Invoices/Paid/invoice-2026-001.pdf",
    pathLower: "/invoices/paid/invoice-2026-001.pdf",
    parentPath: "/Invoices/Paid",
  } satisfies JsonValue,
  delete_file: pdf,
  share_file: (config: { action: "create" | "list" | "remove" }): JsonValue => {
    if (config.action === "list") return { links: [link], count: 1, hasMore: false };
    if (config.action === "remove") return { removed: true, url: link.url };
    return { ...link, created: true };
  },
  get_temporary_link: {
    link: "https://uc0a1b2c3d4e5f6.dl.dropboxusercontent.com/cd/0/get/AbCdEfGh/file",
    file: pdf,
  } satisfies JsonValue,
  save_url: { completed: true, jobId: null, file: pdf } satisfies JsonValue,
  get_account: {
    accountId,
    name: "Jane Doe",
    email: "jane.doe@example.com",
    country: "US",
    accountType: "basic",
    usedBytes: 1288490188,
    allocatedBytes: 2147483648,
    usedPercent: 60,
  } satisfies JsonValue,
};
