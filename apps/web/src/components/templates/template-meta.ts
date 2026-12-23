import { plugins } from "@repo/engine/registry";

import {
  categoryLabelOf,
  categoryLabels,
  isTemplateCategory,
  templateCategories,
} from "~/lib/templates/categories";
import type { TemplateCategory } from "~/lib/templates/categories";
import type { getDirectoryTemplate, getSharedTemplate } from "~/lib/templates/functions";

export type PublicTemplate = NonNullable<
  Awaited<ReturnType<typeof getSharedTemplate>> | Awaited<ReturnType<typeof getDirectoryTemplate>>
>;

export { categoryLabelOf, categoryLabels, isTemplateCategory, templateCategories };
export type { TemplateCategory };

export function pluginOf(id: string) {
  return plugins.find((plugin) => plugin.id === id) ?? null;
}

export function uniquePlugins(requirements: PublicTemplate["requirements"]) {
  const seen = new Set<string>();
  return requirements.plugins.filter((plugin) => {
    if (seen.has(plugin.plugin)) return false;
    seen.add(plugin.plugin);
    return true;
  });
}

export function listingStatusOf(input: { wantsListing: boolean; latestReviewStatus: string }) {
  if (!input.wantsListing) return "Not listed";
  if (input.latestReviewStatus === "pending") return "In review";
  if (input.latestReviewStatus === "approved") return "Approved";
  if (input.latestReviewStatus === "rejected") return "Rejected";
  return "Not listed";
}

export function importCountLabel(count: number) {
  return count === 1 ? "1 import" : `${count} imports`;
}

export function missingSetupNotice(missing: { plugins: string[]; secrets: string[] }) {
  const parts: string[] = [];
  if (missing.plugins.length > 0) {
    parts.push(
      missing.plugins.length === 1
        ? `plugin ${missing.plugins[0]}`
        : `plugins ${missing.plugins.join(", ")}`,
    );
  }
  if (missing.secrets.length > 0) {
    parts.push(
      missing.secrets.length === 1
        ? `secret ${missing.secrets[0]}`
        : `secrets ${missing.secrets.join(", ")}`,
    );
  }
  if (parts.length === 0) return "It arrived as a draft and is off.";
  return `It arrived as a draft and is off. Still needs setup: ${parts.join(" and ")}.`;
}
