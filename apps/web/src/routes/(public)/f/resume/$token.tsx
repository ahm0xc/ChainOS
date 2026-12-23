import { createFileRoute, notFound } from "@tanstack/react-router";

import { FormPageView } from "~/components/public/form-page";
import { getResumeFormPage, submitResumeFormPage } from "~/lib/forms/functions";

export const Route = createFileRoute("/(public)/f/resume/$token")({
  loader: async ({ params }) => {
    const page = await getResumeFormPage({ data: { token: params.token } });
    if (!page) throw notFound();
    return page;
  },
  component: ResumeFormRoute,
});

function ResumeFormRoute() {
  const { token } = Route.useParams();
  const page = Route.useLoaderData();

  return (
    <FormPageView
      page={page}
      note={null}
      submit={(values) => submitResumeFormPage({ data: { token, values } })}
    />
  );
}
