import { createError, definePlugin, isHamurError } from "hamur/server";

// Services throw plain errors whose messages the UI shows in its toasts.
export const errorMessagesPlugin = definePlugin((server) => {
  server.hooks.hook("function:error", (error) => {
    if (error instanceof Error && !isHamurError(error)) {
      return createError({ status: 500, message: error.message });
    }
  });
});
