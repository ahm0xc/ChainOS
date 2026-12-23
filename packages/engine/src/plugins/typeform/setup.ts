import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const typeformSetup: SetupDefinition = {
  always: scopes("accounts:read", "workspaces:read"),
  nodes: {
    response: scopes("webhooks:write"),
    list_responses: scopes("responses:read", "forms:read"),
    get_response: scopes("responses:read", "forms:read"),
    delete_responses: scopes("responses:write"),
    download_file: scopes("responses:read"),
    list_forms: scopes("forms:read"),
    get_form: scopes("forms:read"),
    create_form: scopes("forms:write"),
    duplicate_form: scopes("forms:read", "forms:write"),
    update_form: scopes("forms:read", "forms:write"),
    set_choices: scopes("forms:read", "forms:write"),
    delete_form: scopes("forms:write"),
    get_insights: scopes("forms:read"),
    list_workspaces: scopes("workspaces:read"),
  },
  steps: [
    {
      title: "Generate a personal token",
      body: "Choose **Generate a new token** and enter a name such as `ChainOS`.",
      link: { label: "Open your Typeform tokens", url: "https://admin.typeform.com/user/tokens" },
    },
    {
      title: "Pick the scopes",
      body: "Choose custom scopes and tick these.",
      showsPermissions: true,
    },
    {
      title: "Copy the token",
      body: "It starts with `tfp_` and Typeform shows it only once. Leave **API address** empty unless your account is in the EU data center.",
    },
  ],
};
