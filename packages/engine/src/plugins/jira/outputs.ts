import { out } from "../output.ts";

const accountIdExample = "5b10a2844c20165700ede21g";
const dateExample = "2026-01-15T09:30:00.000+0000";
const issueUrlExample = "https://acme.atlassian.net/browse/ENG-123";

const hasMore = out.boolean("Whether there are more results than were returned.");

const person = (description: string) =>
  out.nullable(
    out.object(
      {
        accountId: out.nullable(out.string("The account ID of the person.", accountIdExample)),
        name: out.nullable(out.string("The name of the person.", "Jane Doe")),
        email: out.nullable(
          out.string("The email address, when the person shows it.", "jane@example.com"),
        ),
      },
      description,
    ),
  );

const status = (description: string) =>
  out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the status.", "10001")),
        name: out.nullable(out.string("The name of the status.", "In Progress")),
        category: out.nullable(
          out.string("new for to do, indeterminate for in progress, or done.", "indeterminate"),
        ),
      },
      description,
    ),
  );

const issueType = {
  id: out.nullable(out.string("The ID of the issue type.", "10002")),
  name: out.nullable(out.string("The name of the issue type.", "Bug")),
  isSubtask: out.boolean("Whether it is a sub-task type."),
};

const issueFields = {
  id: out.nullable(out.string("The ID of the issue.", "10042")),
  key: out.nullable(out.string("The key of the issue.", "ENG-123")),
  url: out.nullable(out.string("The link to the issue.", issueUrlExample)),
  summary: out.nullable(out.string("The summary of the issue.", "Login fails on Safari")),
  description: out.nullable(out.string("The description, as plain text.")),
  type: out.nullable(out.object(issueType, "The type of the issue.")),
  status: status("The status of the issue."),
  priority: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the priority.", "2")),
        name: out.nullable(out.string("The name of the priority.", "High")),
      },
      "The priority of the issue.",
    ),
  ),
  project: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the project.", "10000")),
        key: out.nullable(out.string("The key of the project.", "ENG")),
        name: out.nullable(out.string("The name of the project.", "Engineering")),
      },
      "The project the issue is in.",
    ),
  ),
  assignee: person("Who the issue is assigned to."),
  reporter: person("Who reported the issue."),
  creator: person("Who created the issue."),
  labels: out.list(out.string(undefined, "bug"), "The labels."),
  components: out.list(out.string(undefined, "Web"), "The names of the components."),
  fixVersions: out.list(out.string(undefined, "2.4"), "The names of the fix versions."),
  parentKey: out.nullable(out.string("The key of the parent issue or epic.", "ENG-100")),
  dueDate: out.nullable(out.string("The due date.", "2026-01-31")),
  resolution: out.nullable(out.string("The resolution, once resolved.", "Done")),
  createdAt: out.nullable(out.string("When the issue was created.", dateExample)),
  updatedAt: out.nullable(out.string("When the issue was last changed.", dateExample)),
  resolvedAt: out.nullable(out.string("When the issue was resolved.", dateExample)),
  fields: out.record("Any other fields, such as custom fields, as Jira sent them."),
};

export const issueOutput = out.object(issueFields, "The issue.");

export const issuesOutput = out.object(
  {
    count: out.number("How many issues were returned.", 25),
    hasMore,
    items: out.list(out.object(issueFields), "The issues."),
  },
  "The issues that match.",
);

export const deletedIssueOutput = out.object(
  {
    issue: out.string("The key or the ID of the deleted issue.", "ENG-123"),
    isDeleted: out.boolean("Always true."),
  },
  "The deleted issue.",
);

const transitionFields = {
  id: out.nullable(out.string("The ID of the transition.", "31")),
  name: out.nullable(out.string("The name of the transition.", "Start progress")),
  status: status("The status the transition leads to."),
};

export const transitionsOutput = out.object(
  {
    count: out.number("How many transitions the issue can take now.", 3),
    items: out.list(out.object(transitionFields), "The transitions."),
  },
  "Where the issue can move from its current status.",
);

const commentFields = {
  id: out.nullable(out.string("The ID of the comment.", "10100")),
  body: out.nullable(out.string("The comment, as plain text.", "Fixed in the next release.")),
  url: out.nullable(
    out.string("The link to the comment.", `${issueUrlExample}?focusedCommentId=10100`),
  ),
  issueKey: out.nullable(out.string("The key of the issue the comment is on.", "ENG-123")),
  author: person("Who wrote the comment."),
  updatedBy: person("Who last changed the comment."),
  isInternal: out.boolean("Whether it is an internal note of a service project."),
  createdAt: out.nullable(out.string("When the comment was written.", dateExample)),
  updatedAt: out.nullable(out.string("When the comment was last changed.", dateExample)),
};

export const commentOutput = out.object(commentFields, "The comment.");

export const commentsOutput = out.object(
  {
    count: out.number("How many comments were returned.", 4),
    hasMore,
    items: out.list(out.object(commentFields), "The comments."),
  },
  "The comments of the issue.",
);

export const deletedCommentOutput = out.object(
  {
    issue: out.string("The key or the ID of the issue.", "ENG-123"),
    commentId: out.string("The ID of the deleted comment.", "10100"),
    isDeleted: out.boolean("Always true."),
  },
  "The deleted comment.",
);

const projectFields = {
  id: out.nullable(out.string("The ID of the project.", "10000")),
  key: out.nullable(out.string("The key of the project.", "ENG")),
  name: out.nullable(out.string("The name of the project.", "Engineering")),
  description: out.nullable(out.string("The description of the project.")),
  type: out.nullable(out.string("software, service_desk or business.", "software")),
  style: out.nullable(out.string("next-gen for team-managed, classic for company-managed.")),
  isPrivate: out.boolean("Whether only its members can see the project."),
  lead: person("Who leads the project."),
  url: out.nullable(
    out.string("The link to the project.", "https://acme.atlassian.net/browse/ENG"),
  ),
  issueTypes: out.list(out.object(issueType), "The issue types of the project."),
};

export const projectOutput = out.object(projectFields, "The project.");

export const projectsOutput = out.object(
  {
    count: out.number("How many projects were returned.", 12),
    hasMore,
    items: out.list(out.object(projectFields), "The projects."),
  },
  "The projects that match.",
);

const userFields = {
  accountId: out.nullable(out.string("The account ID of the person.", accountIdExample)),
  name: out.nullable(out.string("The name of the person.", "Jane Doe")),
  email: out.nullable(
    out.string("The email address, when the person shows it.", "jane@example.com"),
  ),
  type: out.nullable(
    out.string("atlassian for a person, app for an app, or customer.", "atlassian"),
  ),
  isActive: out.boolean("Whether the account is active."),
  timeZone: out.nullable(out.string("The time zone of the person.", "Europe/Berlin")),
  avatarUrl: out.nullable(out.string("The link to the profile picture.")),
};

export const userOutput = out.object(userFields, "The person.");

export const usersOutput = out.object(
  {
    count: out.number("How many people were returned.", 8),
    hasMore,
    items: out.list(out.object(userFields), "The people."),
  },
  "The people that match.",
);

export const requestOutput = out.object(
  { data: out.unknown("What Jira answered, as it sent it.") },
  "The answer of the Jira API.",
);

export const eventOutput = out.object(
  {
    id: out.nullable(out.string("The ID of this delivery. It stays the same when Jira retries.")),
    event: out.string("The Jira webhook event.", "jira:issue_updated"),
    action: out.string("created, updated or deleted.", "updated"),
    type: out.nullable(
      out.string("What kind of issue change it was, as Jira names it.", "issue_generic"),
    ),
    actor: person("Who made the change."),
    issue: out.nullable(out.object(issueFields, "The issue the event is about.")),
    comment: out.nullable(out.object(commentFields, "The comment, for comment events.")),
    changed: out.list(out.string(undefined, "status"), "The fields an update changed."),
    changes: out.list(
      out.object({
        field: out.nullable(out.string("The field that changed.", "status")),
        from: out.nullable(out.string("The old value, as an ID.", "10000")),
        fromText: out.nullable(out.string("The old value, in words.", "To Do")),
        to: out.nullable(out.string("The new value, as an ID.", "10001")),
        toText: out.nullable(out.string("The new value, in words.", "In Progress")),
      }),
      "What an update changed.",
    ),
    createdAt: out.nullable(out.string("When the event happened.", "2026-01-15T09:30:00.000Z")),
    payload: out.record("The full payload, as Jira sent it."),
  },
  "The Jira event.",
);
