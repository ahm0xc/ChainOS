import type { InstallValues, PluginHttp } from "../contract.ts";
import { callLinear, isRecord, listOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { isUuid } from "./input.ts";

export type Call = { http: PluginHttp; installed: InstallValues | null };

export type Wanted = {
  team?: string | null;
  status?: string | null;
  assignee?: string | null;
  labels?: string[];
  project?: string | null;
};

export type Found = {
  teamId: string | null;
  stateId: string | null;
  assigneeId: string | null;
  labelIds: string[];
  projectId: string | null;
};

const lookupQuery = `query Lookup(
  $team: TeamFilter
  $user: UserFilter
  $labels: IssueLabelFilter
  $project: ProjectFilter
  $withTeam: Boolean!
  $withStates: Boolean!
  $withUser: Boolean!
  $withLabels: Boolean!
  $withProject: Boolean!
) {
  teams(filter: $team, first: 10) @include(if: $withTeam) { nodes { id key name } }
  workflowStates(filter: { team: $team }, first: 100) @include(if: $withStates) {
    nodes { id name type }
  }
  users(filter: $user, first: 10) @include(if: $withUser) { nodes { id name email } }
  issueLabels(filter: $labels, first: 100) @include(if: $withLabels) {
    nodes { id name isGroup team { id } }
  }
  projects(filter: $project, first: 10) @include(if: $withProject) { nodes { id name } }
}`;

function same(first: string | null, second: string) {
  return first?.trim().toLowerCase() === second.trim().toLowerCase();
}

export function teamFilterOf(team: string): JsonRecord {
  if (isUuid(team)) return { id: { eq: team } };
  return { or: [{ key: { eqIgnoreCase: team } }, { name: { eqIgnoreCase: team } }] };
}

export function userFilterOf(user: string): JsonRecord {
  if (isUuid(user)) return { id: { eq: user } };
  if (same(user, "me")) return { isMe: { eq: true } };
  const name = user.replace(/^@/, "");
  return {
    or: [
      { email: { eqIgnoreCase: name } },
      { name: { eqIgnoreCase: name } },
      { displayName: { eqIgnoreCase: name } },
    ],
  };
}

export function projectFilterOf(project: string): JsonRecord {
  return isUuid(project) ? { id: { eq: project } } : { name: { eqIgnoreCase: project } };
}

function nodesOf(data: JsonRecord, field: string) {
  return listOf(recordOf(data[field])?.nodes).filter(isRecord);
}

// A team key or an email address belongs to one thing only, so it settles a name that several share.
function onlyIdOf(
  data: JsonRecord,
  field: string,
  options: {
    wanted: string;
    uniqueField?: string;
    describe: (node: JsonRecord) => string;
    missing: string;
  },
) {
  const nodes = nodesOf(data, field);
  const { uniqueField } = options;
  const exact = uniqueField
    ? nodes.filter((node) => same(stringOf(node[uniqueField]), options.wanted))
    : [];
  const matches = exact.length > 0 ? exact : nodes;
  if (matches.length > 1) {
    throw new Error(
      `More than one match for ${options.wanted} in Linear: ${matches.map(options.describe).join(", ")}. Use one that is unique, or the ID.`,
    );
  }
  const id = stringOf(matches[0]?.id);
  if (!id) throw new Error(options.missing);
  return id;
}

function stateIdOf(data: JsonRecord, status: string) {
  const states = nodesOf(data, "workflowStates");
  const id = stringOf(states.find((state) => same(stringOf(state.name), status))?.id);
  if (id) return id;
  const names = [...new Set(states.map((state) => stringOf(state.name)).filter(Boolean))];
  throw new Error(
    names.length > 0
      ? `The team has no status ${status}. Its statuses are ${names.join(", ")}.`
      : `The team has no status ${status}.`,
  );
}

function labelIdOf(data: JsonRecord, name: string, teamId: string | null) {
  const named = nodesOf(data, "issueLabels").filter(
    (label) => same(stringOf(label.name), name) && label.isGroup !== true,
  );
  const teamOf = (label: JsonRecord) => stringOf(recordOf(label.team)?.id);
  const label =
    named.find((item) => teamId !== null && teamOf(item) === teamId) ??
    named.find((item) => teamOf(item) === null);
  const id = stringOf(label?.id);
  if (id) return id;
  throw new Error(
    named.length > 0
      ? `The label ${name} belongs to another team, so this issue cannot use it.`
      : `Linear has no label ${name}. List Labels shows the labels of a team.`,
  );
}

// Turns the names people type into the IDs Linear wants, in one request. IDs pass through.
export async function lookup(call: Call, wanted: Wanted): Promise<Found> {
  const team = wanted.team ?? null;
  const status = wanted.status ?? null;
  const assignee = wanted.assignee ?? null;
  const project = wanted.project ?? null;
  const labels = wanted.labels ?? [];
  const names = labels.filter((label) => !isUuid(label));
  const flags = {
    withTeam: team !== null && !isUuid(team),
    withStates: status !== null && !isUuid(status),
    withUser: assignee !== null && !isUuid(assignee),
    withLabels: names.length > 0,
    withProject: project !== null && !isUuid(project),
  };
  if (flags.withStates && team === null) throw new Error("Enter a team to set a status.");
  const data = Object.values(flags).some(Boolean)
    ? await callLinear({
        http: call.http,
        values: call.installed,
        query: lookupQuery,
        variables: {
          ...flags,
          team: team === null ? null : teamFilterOf(team),
          user: flags.withUser ? userFilterOf(assignee ?? "") : null,
          labels: flags.withLabels
            ? { or: names.map((name) => ({ name: { eqIgnoreCase: name } })) }
            : null,
          project: flags.withProject ? projectFilterOf(project ?? "") : null,
        },
      })
    : {};
  const teamId = flags.withTeam
    ? onlyIdOf(data, "teams", {
        wanted: team ?? "",
        uniqueField: "key",
        describe: (node) => `${stringOf(node.name)} (${stringOf(node.key)})`,
        missing: `Linear has no team ${team}. Use the key of the team, such as ENG, its name or its ID.`,
      })
    : team;
  return {
    teamId,
    stateId: flags.withStates ? stateIdOf(data, status ?? "") : status,
    assigneeId: flags.withUser
      ? onlyIdOf(data, "users", {
          wanted: assignee ?? "",
          uniqueField: "email",
          describe: (node) => `${stringOf(node.name)} <${stringOf(node.email)}>`,
          missing: `Linear has no member ${assignee}. Use an email address, a full name, me or a user ID.`,
        })
      : assignee,
    labelIds: labels.map((label) => (isUuid(label) ? label : labelIdOf(data, label, teamId))),
    projectId: flags.withProject
      ? onlyIdOf(data, "projects", {
          wanted: project ?? "",
          describe: (node) => `${stringOf(node.name)} (${stringOf(node.id)})`,
          missing: `Linear has no project ${project}. Use its name or its ID.`,
        })
      : project,
  };
}
