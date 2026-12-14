import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import * as service from "./service";

export const getOverview = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    return service.getOverview(user.id);
  },
});
