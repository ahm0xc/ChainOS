const order = { id: 42, status: "paid", total: 129.5, created_at: "2026-01-15T09:30:00+00:00" };

const user = {
  id: "3f2b9c1e-7a4d-4e8b-9c6a-1d5e2f8a0b47",
  email: "ada@example.com",
  phone: null,
  role: "authenticated",
  userMetadata: { name: "Ada" },
  appMetadata: { provider: "email" },
  emailConfirmedAt: "2026-01-15T09:30:00Z",
  lastSignInAt: null,
  createdAt: "2026-01-15T09:30:00Z",
  updatedAt: "2026-01-15T09:30:00Z",
};

export const supabaseSamples = {
  order,
  rows: { rows: [order], count: 1 },
  singleRow: { found: true, row: order },
  rpc: { result: { total: 129.5 } },
  upload: {
    bucket: "avatars",
    path: "users/ada.png",
    id: "8d1c5b2a-0f3e-4a9d-b7c6-2e4f6a8b0c1d",
    size: 2048,
    mimeType: "image/png",
  },
  download: {
    bucket: "avatars",
    path: "users/ada.png",
    file: { name: "ada.png", mimeType: "image/png", size: 2048 },
  },
  signedUrl: {
    url: "https://abcdefgh.supabase.co/storage/v1/object/sign/avatars/users/ada.png?token=eyJhbGciOi",
    expiresIn: 3600,
  },
  files: {
    files: [
      {
        name: "ada.png",
        path: "users/ada.png",
        isFolder: false,
        id: "8d1c5b2a-0f3e-4a9d-b7c6-2e4f6a8b0c1d",
        size: 2048,
        mimeType: "image/png",
        createdAt: "2026-01-15T09:30:00Z",
        updatedAt: "2026-01-15T09:30:00Z",
      },
    ],
    count: 1,
  },
  deletedFile: { deleted: true, bucket: "avatars", path: "users/ada.png" },
  user,
  users: { users: [user], count: 1, page: 1, total: 1 },
  deletedUser: { deleted: true, id: user.id },
  function: { status: 200, body: { message: "Hello Ada" } },
  change: { type: "INSERT", table: "orders", schema: "public", record: order, old_record: null },
};
