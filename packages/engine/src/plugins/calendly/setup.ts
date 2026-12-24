import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

const read = "scheduled_events:read";
const write = "scheduled_events:write";
const webhooks = "webhooks:write";

export const calendlySetup: SetupDefinition = {
  always: scopes("users:read"),
  nodes: {
    meeting_booked: scopes(read, webhooks),
    meeting_canceled: scopes(read, webhooks),
    invitee_no_show: scopes(read, webhooks),
    routing_form_submitted: scopes("routing_forms:read", webhooks),
    new_meeting: scopes(read),
    list_event_types: scopes("event_types:read"),
    list_events: scopes(read),
    get_event: scopes(read),
    list_invitees: scopes(read),
    get_invitee: scopes(read),
    cancel_event: scopes(write),
    create_link: scopes("scheduling_links:write"),
    available_times: scopes("event_types:read"),
    busy_times: scopes("availability:read"),
    mark_no_show: scopes(write),
    remove_no_show: scopes(write),
    book_meeting: (config) =>
      config && !(Array.isArray(config.questions) && config.questions.length > 0)
        ? scopes(write)
        : scopes(write, "event_types:read"),
  },
  steps: [
    {
      title: "Create a token",
      body: "Choose **Create personal access token** and enter a name such as `ChainOS`.",
      link: {
        label: "Open Calendly tokens",
        url: "https://calendly.com/app/developer?tab=personal_access_tokens",
      },
    },
    {
      title: "Pick the scopes",
      body: "Tick these.",
      showsPermissions: true,
    },
    {
      title: "Paste the token",
      body: "Create it, enter the code Calendly emails you, and paste the token into **Personal access token**. Calendly shows it only once.",
    },
  ],
};
