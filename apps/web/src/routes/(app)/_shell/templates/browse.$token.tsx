import { Link, createFileRoute, getRouteApi } from "@tanstack/react-router";

import { TemplateDetail, TemplateDetailPending } from "~/components/templates/template-detail";
import { getDirectoryTemplate } from "~/lib/templates/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export const Route = createFileRoute("/(app)/_shell/templates/browse/$token")({
  loader: ({ params }) => getDirectoryTemplate({ data: { token: params.token } }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.name ?? "Template"} · Chainos` }],
  }),
  component: DirectoryTemplateRoute,
  pendingComponent: DirectoryTemplatePending,
});

function DirectoryTemplateRoute() {
  const template = Route.useLoaderData();
  const projects = shellRoute.useLoaderData();

  return (
    <TemplateDetail
      template={template}
      source="directory"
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
