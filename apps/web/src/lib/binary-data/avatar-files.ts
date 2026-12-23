import { avatarLimits } from "~/lib/account/avatar";
import { uuidv7 } from "~/lib/id";

import { avatarFolder } from "./blob-store";
import { binaryDataConfig } from "./config";
import { activeStore } from "./run-files";

const kinds = [
  { extension: "png", mimeType: "image/png", signature: [0x89, 0x50, 0x4e, 0x47], offset: 0 },
  { extension: "jpg", mimeType: "image/jpeg", signature: [0xff, 0xd8, 0xff], offset: 0 },
  { extension: "webp", mimeType: "image/webp", signature: [0x57, 0x45, 0x42, 0x50], offset: 8 },
];

const filePattern = /^[0-9a-f-]{36}\.(png|jpg|webp)$/;

type AvatarOwner = { id: string; image?: string | null };

function kindOf(bytes: Uint8Array) {
  return kinds.find(({ signature, offset }) =>
    signature.every((byte, index) => bytes[offset + index] === byte),
  );
}

// The user row keeps the key of the picture in the bucket. Anything else in it, such as a
// picture address from a sign-in provider, is not ours to read or delete.
function keyOf(user: AvatarOwner) {
  const folder = `${avatarFolder}/${user.id}/`;
  if (!user.image?.startsWith(folder)) return null;
  return filePattern.test(user.image.slice(folder.length)) ? user.image : null;
}

function store() {
  return avatarUploadsEnabled() ? (activeStore()?.store ?? null) : null;
}

export function avatarUploadsEnabled() {
  return binaryDataConfig().mode === "s3";
}

export async function saveAvatar(userId: string, bytes: Uint8Array) {
  const target = store();
  if (!target) throw new Error("Picture uploads are turned off on this server.");
  if (bytes.byteLength > avatarLimits.maxBytes) {
    throw new Error("That picture is too large. Use one under 2 MB.");
  }
  const kind = kindOf(bytes);
  if (!kind) throw new Error("Use a PNG, JPEG or WebP picture.");
  const key = `${avatarFolder}/${userId}/${uuidv7()}.${kind.extension}`;
  await target.write(key, bytes);
  return key;
}

export async function uploadedAvatarUrlOf(user: AvatarOwner) {
  const key = keyOf(user);
  const kind = kinds.find(({ extension }) => key?.endsWith(`.${extension}`));
  if (!key || !kind) return null;
  try {
    return (await store()?.signedUrl?.(key, kind.mimeType)) ?? null;
  } catch {
    return null;
  }
}

export async function deleteAvatar(user: AvatarOwner) {
  const key = keyOf(user);
  if (key) await store()?.remove(key);
}
