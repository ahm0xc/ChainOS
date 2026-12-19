export const templateCategories = [
  "notifications",
  "messaging",
  "data-sync",
  "ai",
  "devops",
  "crm",
  "finance",
  "support",
  "content",
  "scheduling",
] as const;

export type TemplateCategory = (typeof templateCategories)[number];

export const categoryLabels: Record<TemplateCategory, string> = {
  notifications: "Notifications",
  messaging: "Messaging",
  "data-sync": "Data sync",
  ai: "AI",
  devops: "DevOps",
  crm: "CRM",
  finance: "Finance",
  support: "Support",
  content: "Content",
  scheduling: "Scheduling",
};

export function isTemplateCategory(value: unknown): value is TemplateCategory {
  return typeof value === "string" && (templateCategories as readonly string[]).includes(value);
}

export function categoryLabelOf(category: string | null | undefined) {
  if (!category || !isTemplateCategory(category)) return null;
  return categoryLabels[category];
}
