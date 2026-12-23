import { createFileRoute, notFound } from "@tanstack/react-router";

import { PageBody, PageHeader } from "~/components/app/page";
import { TemplateManage } from "~/components/templates/template-manage";
import { Skeleton } from "~/components/ui/skeleton";
import { getMyTemplate } from "~/lib/templates/functions";

export const Route = createFileRoute("/(app)/_shell/templates/$templateId")({
  loader: async ({ params }) => {
    if (params.templateId === "browse") throw notFound();
    const template = await getMyTemplate({ data: { templateId: params.templateId } });
    return { template, canUpdate: template.canUpdate };
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.template.name ?? "Template"} · Chainos` }],
  }),
  component: ManageTemplateRoute,
  pendingComponent: ManageTemplatePending,
});

function ManageTemplateRoute() {
  const { template, canUpdate } = Route.useLoaderData();
  return <TemplateManage template={template} canUpdate={canUpdate} />;
}

function ManageTemplatePending() {
  return (
    <>
      <PageHeader title={undefined} />
      <PageBody>
        <Skeleton className="h-40 w-full rounded-[14px]" />
        <Skeleton className="h-64 w-full rounded-[14px]" />
      </PageBody>
    </>
  );
}
