export const slugMaxLength = 48;

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(value: string) {
  const slug = value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, slugMaxLength)
    .replace(/-+$/g, "");
  return slug || "project";
}

export function freeSlug(name: string, taken: ReadonlySet<string>) {
  const base = slugify(name);
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix++) {
    const ending = `-${suffix}`;
    const slug = `${base.slice(0, slugMaxLength - ending.length).replace(/-+$/, "")}${ending}`;
    if (!taken.has(slug)) return slug;
  }
}
