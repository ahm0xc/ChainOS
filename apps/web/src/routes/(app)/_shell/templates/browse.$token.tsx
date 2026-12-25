import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { Link } from "~/components/app/link";
import { TemplateDetail, TemplateDetailPending } from "~/components/templates/template-detail";
import { getTemplateView } from "~/lib/templates/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export const Route = createFileRoute("/(app)/_shell/templates/browse/$token")({
  loader: ({ params }) => getTemplateView({ data: { token: params.token, prefer: "directory" } }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.template.name ?? "Template"} · Chainos` }],
  }),
  component: DirectoryTemplateRoute,
  pendingComponent: DirectoryTemplatePending,
});

function DirectoryTemplateRoute() {
  const { template, source } = Route.useLoaderData();
  const projects = shellRoute.useLoaderData();

  return (
    <TemplateDetail
      template={template}
      source={source}
      signedIn
      projects={projects}
      chrome="app"
      parent={
        <Link to="/templates" search={{ tab: "browse" }}>
          Templates
        </Link>
      }
    />
  );
}

function DirectoryTemplatePending() {
  return <TemplateDetailPending chrome="app" />;
}
