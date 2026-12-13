const base = "/docs";

export const sections = [
  { id: "general", label: "General", href: `${base}/general/getting-started/introduction/` },
  { id: "cloud", label: "Cloud", href: `${base}/cloud/overview/` },
  { id: "self-hosted", label: "Self-hosted", href: `${base}/self-hosted/overview/` },
] as const;

export type Section = (typeof sections)[number];

export function sectionIdOf(pathname: string) {
  return pathname.split("/").filter((part) => part.length > 0 && part !== "docs")[0] ?? "";
}

export function sectionOf(pathname: string): Section {
  const id = sectionIdOf(pathname);
  return sections.find((section) => section.id === id) ?? sections[0];
}
