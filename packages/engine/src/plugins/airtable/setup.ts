import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

const read = "data.records:read";
const write = "data.records:write";
const schema = "schema.bases:read";

export const airtableSetup: SetupDefinition = {
  nodes: {
    new_record: scopes(read),
    updated_record: scopes(read),
    list_records: scopes(read),
    get_record: scopes(read),
    search_records: scopes(read),
    create_records: scopes(write),
    update_records: scopes(write),
    upsert_records: scopes(write),
    delete_records: scopes(write),
    list_bases: scopes(schema),
    get_base_schema: scopes(schema),
  },
  steps: [
    {
      title: "Create a token",
      body: "Choose **Create new token** and enter a name such as `ChainOS`.",
      link: { label: "Open Airtable tokens", url: "https://airtable.com/create/tokens" },
    },
    {
      title: "Add its scopes",
      body: "Under **Scopes**, add these.",
      showsPermissions: true,
    },
    {
      title: "Give it access",
      body: "Under **Access**, add each base the workflow uses. The token cannot see any other base.",
    },
    {
      title: "Paste the token",
      body: "Create the token and paste it into **Personal access token**. Airtable shows it only once.",
    },
  ],
};
