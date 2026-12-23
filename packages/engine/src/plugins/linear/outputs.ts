import { out } from "../output.ts";

const idExample = "2174add1-f7c8-44e3-bbf3-2d60b5ea8bc9";
const dateExample = "2026-01-15T09:30:00.000Z";
const issueUrlExample = "https://linear.app/acme/issue/ENG-123/login-fails-on-safari";

const hasMore = out.boolean("Whether there are more results than were returned.");

const person = (description: string) =>
  out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the person.", idExample)),
        name: out.nullable(out.string("The name of the person.", "Jane Doe")),
        email: out.nullable(out.string("The email address of the person.", "jane@example.com")),
      },
      description,
    ),
  );

const issueFields = {
  id: out.nullable(out.string("The ID of the issue.", idExample)),
  identifier: out.nullable(out.string("The short name of the issue.", "ENG-123")),
  number: out.nullable(out.number("The number of the issue in its team.", 123)),
  title: out.nullable(out.string("The title of the issue.", "Login fails on Safari")),
  description: out.nullable(out.string("The description, as Markdown.")),
  url: out.nullable(out.string("The link to the issue.", issueUrlExample)),
  branchName: out.nullable(
    out.string("The git branch name Linear suggests.", "jane/eng-123-login-fails-on-safari"),
  ),
  priority: out.nullable(
    out.number("0 for none, 1 for urgent, 2 for high, 3 for medium and 4 for low.", 2),
  ),
  priorityLabel: out.nullable(out.string("The priority in words.", "High")),
  estimate: out.nullable(out.number("The estimate of the issue.", 3)),
  dueDate: out.nullable(out.string("The due date.", "2026-01-31")),
  status: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the status.", idExample)),
        name: out.nullable(out.string("The name of the status.", "In Progress")),
        type: out.nullable(
          out.string("triage, backlog, unstarted, started, completed or canceled.", "started"),
        ),
      },
      "The status of the issue.",
    ),
  ),
  team: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the team.", idExample)),
        key: out.nullable(out.string("The key of the team.", "ENG")),
        name: out.nullable(out.string("The name of the team.", "Engineering")),
      },
      "The team that owns the issue.",
    ),
  ),
  assignee: person("Who the issue is assigned to."),
  creator: person("Who created the issue."),
  project: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the project.", idExample)),
        name: out.nullable(out.string("The name of the project.", "Mobile app")),
      },
      "The project the issue is in.",
    ),
  ),
  cycle: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the cycle.", idExample)),
        number: out.nullable(out.number("The number of the cycle.", 12)),
        name: out.nullable(out.string("The name of the cycle.")),
      },
      "The cycle the issue is in.",
    ),
  ),
  parentId: out.nullable(out.string("The ID of the parent issue.")),
  labels: out.list(out.string(undefined, "Bug"), "The names of the labels."),
  createdAt: out.nullable(out.string("When the issue was created.", dateExample)),
  updatedAt: out.nullable(out.string("When the issue was last changed.", dateExample)),
  startedAt: out.nullable(out.string("When work on the issue started.", dateExample)),
  completedAt: out.nullable(out.string("When the issue was completed.", dateExample)),
  canceledAt: out.nullable(out.string("When the issue was canceled.", dateExample)),
  archivedAt: out.nullable(out.string("When the issue was archived.", dateExample)),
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

const commentFields = {
  id: out.nullable(out.string("The ID of the comment.", idExample)),
  body: out.nullable(out.string("The comment, as Markdown.", "Fixed in the next release.")),
  url: out.nullable(out.string("The link to the comment.")),
  parentId: out.nullable(out.string("The ID of the comment this one replies to.")),
  user: person("Who wrote the comment."),
  issue: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the issue.", idExample)),
        identifier: out.nullable(out.string("The short name of the issue.", "ENG-123")),
        title: out.nullable(out.string("The title of the issue.", "Login fails on Safari")),
        url: out.nullable(out.string("The link to the issue.", issueUrlExample)),
      },
      "The issue the comment is on.",
    ),
  ),
  createdAt: out.nullable(out.string("When the comment was written.", dateExample)),
  updatedAt: out.nullable(out.string("When the comment was last changed.", dateExample)),
};

export const commentOutput = out.object(commentFields, "The comment.");

export const commentsOutput = out.object(
  {
    count: out.number("How many comments were returned.", 4),
    hasMore,
    items: out.list(out.object(commentFields), "The comments, oldest first."),
  },
  "The comments of the issue.",
);

export const eventOutput = out.object(
  {
    id: out.nullable(out.string("The ID of this delivery. Use it to skip repeats.", idExample)),
    event: out.nullable(
      out.string("What the event is about, such as Issue, Comment or Project.", "Issue"),
    ),
    action: out.nullable(out.string("create, update or remove.", "create")),
    actor: out.nullable(
      out.object(
        {
          id: out.nullable(out.string("The ID of the actor.", idExample)),
          name: out.nullable(out.string("The name of the actor.", "Jane Doe")),
          email: out.nullable(out.string("The email address of the actor.")),
          type: out.nullable(out.string("user, or the kind of integration.", "user")),
        },
        "Who made the change.",
      ),
    ),
    url: out.nullable(out.string("The link to what changed.", issueUrlExample)),
    createdAt: out.nullable(out.string("When the change happened.", dateExample)),
    issue: out.nullable(
      out.object(issueFields, "The issue, for issue and SLA events. Empty for other events."),
    ),
    comment: out.nullable(
      out.object(commentFields, "The comment, for comment events. Empty for other events."),
    ),
    changed: out.list(out.string(undefined, "stateId"), "The fields an update changed."),
    previous: out.nullable(out.record("The values those fields had before the update.")),
    data: out.nullable(out.record("What changed, as Linear sent it.")),
    payload: out.record("Everything Linear sent, unchanged.", {
      action: out.optional(out.string("create, update or remove.", "create")),
      type: out.optional(out.string("What the event is about.", "Issue")),
      data: out.optional(out.record("What changed.")),
    }),
  },
  "The Linear event that started the workflow.",
);

export const archivedOutput = out.object(
  {
    issue: out.string("The issue that was archived.", "ENG-123"),
    isTrashed: out.boolean("Whether the issue was moved to the trash."),
  },
  "The issue that was archived.",
);

export const linkOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the link.", idExample)),
    title: out.nullable(out.string("The title of the link.", "Pull request #42")),
    subtitle: out.nullable(out.string("The line under the title.", "Open")),
    url: out.nullable(out.string("The address the link points at.")),
    issue: out.string("The issue the link was added to.", "ENG-123"),
  },
  "The link on the issue.",
);

const projectFields = {
  id: out.nullable(out.string("The ID of the project.", idExample)),
  name: out.nullable(out.string("The name of the project.", "Mobile app")),
  description: out.nullable(out.string("The short description of the project.")),
  url: out.nullable(out.string("The link to the project.")),
  status: out.nullable(out.string("The name of the project's status.", "In Progress")),
  statusType: out.nullable(
    out.string("backlog, planned, started, paused, completed or canceled.", "started"),
  ),
  health: out.nullable(out.string("onTrack, atRisk or offTrack.", "onTrack")),
  progress: out.nullable(out.number("How much is done, from 0 to 1.", 0.4)),
  lead: person("Who leads the project."),
  startDate: out.nullable(out.string("The start date.", "2026-01-05")),
  targetDate: out.nullable(out.string("The target date.", "2026-03-31")),
};

export const projectsOutput = out.object(
  {
    count: out.number("How many projects were returned.", 6),
    hasMore,
    items: out.list(out.object(projectFields), "The projects."),
  },
  "The projects of the workspace.",
);

export const projectUpdateOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the update.", idExample)),
    body: out.nullable(out.string("The update, as Markdown.")),
    health: out.nullable(out.string("onTrack, atRisk or offTrack.", "onTrack")),
    url: out.nullable(out.string("The link to the update.")),
    project: out.nullable(
      out.object(
        {
          id: out.nullable(out.string("The ID of the project.", idExample)),
          name: out.nullable(out.string("The name of the project.", "Mobile app")),
        },
        "The project the update is on.",
      ),
    ),
    user: person("Who posted the update."),
    createdAt: out.nullable(out.string("When the update was posted.", dateExample)),
  },
  "The project update.",
);

export const teamsOutput = out.object(
  {
    count: out.number("How many teams were returned.", 3),
    hasMore,
    items: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the team.", idExample)),
        key: out.nullable(out.string("The key of the team.", "ENG")),
        name: out.nullable(out.string("The name of the team.", "Engineering")),
        description: out.nullable(out.string("What the team is for.")),
        statuses: out.list(
          out.object({
            id: out.nullable(out.string("The ID of the status.", idExample)),
            name: out.nullable(out.string("The name of the status.", "In Progress")),
            type: out.nullable(
              out.string("triage, backlog, unstarted, started, completed or canceled.", "started"),
            ),
          }),
          "The statuses an issue of the team can have, in board order.",
        ),
      }),
      "The teams.",
    ),
  },
  "The teams of the workspace.",
);

export const usersOutput = out.object(
  {
    count: out.number("How many people were returned.", 8),
    hasMore,
    items: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the person.", idExample)),
        name: out.nullable(out.string("The full name of the person.", "Jane Doe")),
        displayName: out.nullable(out.string("The short name of the person.", "jane")),
        email: out.nullable(out.string("The email address of the person.", "jane@example.com")),
        isActive: out.boolean("Whether the account is active."),
        isAdmin: out.boolean("Whether the person is a workspace admin."),
        isGuest: out.boolean("Whether the person is a guest."),
        url: out.nullable(out.string("The link to the person's profile.")),
      }),
      "The people.",
    ),
  },
  "The members of the workspace.",
);

export const labelsOutput = out.object(
  {
    count: out.number("How many labels were returned.", 12),
    hasMore,
    items: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the label.", idExample)),
        name: out.nullable(out.string("The name of the label.", "Bug")),
        color: out.nullable(out.string("The color of the label.", "#eb5757")),
        description: out.nullable(out.string("What the label is for.")),
        team: out.nullable(
          out.string("The key of the team that owns it. Empty for a workspace label.", "ENG"),
        ),
        group: out.nullable(out.string("The name of the label group it sits in.")),
        isGroup: out.boolean("Whether it is a group, which cannot be put on an issue itself."),
      }),
      "The labels.",
    ),
  },
  "The issue labels.",
);

export const graphqlOutput = out.object(
  { data: out.record("What the query asked for, as Linear returned it.") },
  "The answer of the Linear API.",
);
