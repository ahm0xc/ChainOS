import { createFileRoute, getRouteApi, notFound } from "@tanstack/react-router";

import {
  TemplateReviewDetail,
  TemplateReviewDetailPending,
} from "~/components/templates/template-review";
import { getTemplateReview } from "~/lib/templates/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export const Route = createFileRoute("/(app)/_shell/review-templates/$versionId")({
  beforeLoad: ({ context }) => {
    if (!context.isAdmin) throw notFound();
  },
  loader: ({ params }) => getTemplateReview({ data: { versionId: params.versionId } }),
  head: ({ loaderData }) => ({
    meta: [{ title: `Review ${loaderData?.name ?? "template"} · Chainos` }],
  }),
  component: ReviewTemplateRoute,
  pendingComponent: TemplateReviewDetailPending,
});

function ReviewTemplateRoute() {
  const review = Route.useLoaderData();
  const projects = shellRoute.useLoaderData();
  return <TemplateReviewDetail review={review} projects={projects} />;
}
