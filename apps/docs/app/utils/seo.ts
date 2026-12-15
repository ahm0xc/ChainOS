import { useHead, useSeoMeta, useSiteConfig } from "@hamur/adapter-html";

const ogImage = {
  url: "/docs/og-image.png",
  width: 1200,
  height: 630,
  alt: "ChainOS documentation",
};

export function usePageMeta(title: string, description?: string) {
  const site = useSiteConfig();
  useHead({ title });
  useSeoMeta({
    description: description ?? site.description,
    ogTitle: title,
    ogType: "article",
    ogLocale: "en",
    ogDescription: description ?? site.description,
    ogImage,
    twitterCard: "summary_large_image",
    twitterImage: { url: ogImage.url, alt: ogImage.alt },
  });
}
