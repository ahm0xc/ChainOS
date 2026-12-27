import type { SetupDefinition } from "../setup.ts";

export const mysqlSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a database user",
      body: "Make a user for ChainOS that may sign in from your ChainOS server, and grant it only the tables and actions your workflows need.",
    },
    {
      title: "Allow the connection",
      body: "The database has to accept connections from your ChainOS server. A database on a private network needs a self-hosted server with `ALLOW_PRIVATE_NETWORK` turned on.",
    },
    {
      title: "Enter the details",
      body: "Paste a **Connection string**, or fill in **Host**, **Port**, **Database**, **User** and **Password**. Choose **Test** to check them.",
    },
  ],
};
