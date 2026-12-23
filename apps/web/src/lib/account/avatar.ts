export const avatarLimits = { pixels: 256, maxBytes: 2 * 1024 * 1024 };

export const avatarFileTypes = "image/png,image/jpeg,image/webp";

export function avatarUrlOf(user: { id: string; image?: string | null }) {
  return (
    user.image || `https://api.dicebear.com/11.x/disco/svg?seed=${encodeURIComponent(user.id)}`
  );
}

export async function squareAvatarOf(file: File) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = avatarLimits.pixels;
  canvas.height = avatarLimits.pixels;
  canvas
    .getContext("2d")
    ?.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      avatarLimits.pixels,
      avatarLimits.pixels,
    );
  bitmap.close();
  // A browser that cannot write WebP answers with a PNG instead, which the server also takes.
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("That picture could not be read."))),
      "image/webp",
      0.9,
    );
  });
}
