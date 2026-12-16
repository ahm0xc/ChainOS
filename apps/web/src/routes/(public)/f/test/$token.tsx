import { createFileRoute, notFound } from "@tanstack/react-router";

import { FormPageView } from "~/components/public/form-page";
import { getTestFormPage, submitTestFormPage } from "~/lib/forms/functions";

export const Route = createFileRoute("/(public)/f/test/$token")({
  loader: async ({ params }) => {
    const page = await getTestFormPage({ data: { token: params.token } });
    if (!page) throw notFound();
    return page;
  },
  component: TestFormRoute,
});

function TestFormRoute() {
  const { token } = Route.useParams();
  const page = Route.useLoaderData();

  return (
    <FormPageView
      page={page}
      note="This is the test form. A submission runs the current draft once, while you are listening."
      submit={(values) => submitTestFormPage({ data: { token, values } })}
    />
  );
}
