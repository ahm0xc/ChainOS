import { createFileRoute, notFound } from "@tanstack/react-router";

import { FormPageView } from "~/components/public/form-page";
import { getFormPage, submitFormPage } from "~/lib/forms/functions";

export const Route = createFileRoute("/(public)/f/$token")({
  loader: async ({ params }) => {
    const page = await getFormPage({ data: { token: params.token } });
    if (!page) throw notFound();
    return page;
  },
  component: FormRoute,
});

function FormRoute() {
  const { token } = Route.useParams();
  const page = Route.useLoaderData();

  return (
    <FormPageView
      page={page}
      note={null}
      submit={(values) => submitFormPage({ data: { token, values } })}
    />
  );
}
