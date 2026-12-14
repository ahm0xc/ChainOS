import { useHead, useSeoMeta, useSiteConfig } from "@hamur/adapter-html";

export function usePageMeta(title: string, description?: string) {
  const site = useSiteConfig();
  useHead({ title });
  useSeoMeta({
    description: description ?? site.description,
    ogTitle: title,
    ogType: "article",
    ogLocale: "en",
    ogDescription: description ?? site.description,
    twitterCard: "summary_large_image",
  });
}
