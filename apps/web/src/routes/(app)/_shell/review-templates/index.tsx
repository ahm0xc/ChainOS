import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";

import { TemplateReviewList } from "~/components/templates/template-review";
import type { TemplateReviewFilters } from "~/components/templates/template-review";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { isTemplateCategory } from "~/lib/templates/categories";
import { listTemplateReviews } from "~/lib/templates/functions";
import { isReviewRequestType } from "~/lib/templates/review-filter";

export const Route = createFileRoute("/(app)/_shell/review-templates/")({
  validateSearch: (search: Record<string, unknown>): TemplateReviewFilters => ({
    q: typeof search.q === "string" && search.q.trim() ? search.q : undefined,
    request: isReviewRequestType(search.request) ? search.request : undefined,
    category: isTemplateCategory(search.category) ? search.category : undefined,
    page:
      Number.isInteger(search.page) && Number(search.page) > 1 ? Number(search.page) : undefined,
  }),
  beforeLoad: ({ context }) => {
    if (!context.isAdmin) throw notFound();
  },
  loader: () => streamed(listTemplateReviews()),
  head: () => ({ meta: [{ title: "Review templates · Chainos" }] }),
  component: ReviewTemplatesRoute,
  pendingComponent: ReviewTemplatesPending,
});

function ReviewTemplatesRoute() {
  const reviews = useStreamed(Route.useLoaderData());
  const filters = Route.useSearch();
  const navigate = useNavigate();

  return (
    <TemplateReviewList
      reviews={reviews}
      filters={filters}
      onFiltersChange={(patch) =>
        void navigate({
          to: "/review-templates",
          search: (previous) => {
            const next = { ...previous, ...patch };
            return {
              q: next.q?.trim() ? next.q : undefined,
              request: next.request,
              category: next.category,
              page: patch.page && patch.page > 1 ? patch.page : undefined,
            };
          },
          replace: true,
        })
      }
    />
  );
}

function ReviewTemplatesPending() {
  const filters = Route.useSearch();
  return <TemplateReviewList filters={filters} />;
}
