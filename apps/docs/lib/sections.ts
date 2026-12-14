export const sections = [
  { id: "general", label: "General", path: "/general/getting-started/introduction/" },
  { id: "cloud", label: "Cloud", path: "/cloud/overview/" },
  { id: "self-hosted", label: "Self-hosted", path: "/self-hosted/overview/" },
] as const;

export type Section = (typeof sections)[number];

export function sectionIdOf(path: string) {
  return path.split("/").find((part) => part.length > 0) ?? "";
}

export function sectionOf(path: string): Section {
  const id = sectionIdOf(path);
  return sections.find((section) => section.id === id) ?? sections[0];
}

export function withSlash(path: string) {
  return path.endsWith("/") ? path : `${path}/`;
}
