import { createFileRoute } from "@tanstack/react-router";

import { TemplateDetail, TemplateDetailPending } from "~/components/templates/template-detail";
import { getSession } from "~/lib/auth/functions";
import { listProjects } from "~/lib/projects/functions";
import { getSharedTemplate } from "~/lib/templates/functions";

export const Route = createFileRoute("/(public)/t/$token")({
  loader: async ({ params }) => {
    const [template, session] = await Promise.all([
      getSharedTemplate({ data: { token: params.token } }),
      getSession(),
    ]);
    const projects = session ? await listProjects() : [];
    return { template, signedIn: Boolean(session), projects };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.template.name ?? "Template"} · Chainos` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SharedTemplateRoute,
  pendingComponent: SharedTemplatePending,
});

function SharedTemplateRoute() {
  const { template, signedIn, projects } = Route.useLoaderData();

  return (
    <TemplateDetail
      template={template}
      source="link"
      signedIn={signedIn}
      projects={projects}
      chrome="public"
    />
  );
}

function SharedTemplatePending() {
  return <TemplateDetailPending chrome="public" />;
}
