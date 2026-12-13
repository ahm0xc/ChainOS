export const sections = [
  { id: "general", label: "General", href: "/general/getting-started/introduction/" },
  { id: "cloud", label: "Cloud", href: "/cloud/overview/" },
  { id: "self-hosted", label: "Self-hosted", href: "/self-hosted/overview/" },
] as const;

export type Section = (typeof sections)[number];

export function sectionIdOf(pathname: string) {
  return pathname.split("/").find((part) => part.length > 0) ?? "";
}

export function sectionOf(pathname: string): Section {
  const id = sectionIdOf(pathname);
  return sections.find((section) => section.id === id) ?? sections[0];
}
