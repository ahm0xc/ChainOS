import { redirect, type Load } from "hamur/app";

import { getSession } from "#server";

export const load = (async () => {
  if (!(await getSession())) return redirect("/login", 307);
  return null;
}) satisfies Load;
