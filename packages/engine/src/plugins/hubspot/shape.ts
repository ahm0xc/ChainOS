import type { JsonValue } from "../../graph.ts";
import { listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const appBase = "https://app.hubspot.com";

export function recordUrlOf(hubId: string | null, typeId: string, id: string | null) {
  return hubId && id ? `${appBase}/contacts/${hubId}/record/${typeId}/${id}` : null;
}

export function shapeRecord(
  value: JsonValue | undefined,
  typeId: string,
  hubId: string | null,
): JsonRecord {
  const record = recordOf(value);
  const id = stringOf(record.id);
  return {
    id,
    url: recordUrlOf(hubId, typeId, id),
    properties: recordOf(record.properties),
    createdAt: stringOf(record.createdAt),
    updatedAt: stringOf(record.updatedAt),
    isArchived: record.archived === true,
  };
}

export function shapeOwner(value: JsonValue | undefined): JsonRecord {
  const owner = recordOf(value);
  const firstName = stringOf(owner.firstName) ?? "";
  const lastName = stringOf(owner.lastName) ?? "";
  const userId = numberOf(owner.userId);
  return {
    id: stringOf(owner.id),
    email: stringOf(owner.email),
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    userId: userId === null ? stringOf(owner.userId) : String(userId),
    teams: listOf(owner.teams).map((team) => {
      const { id, name, primary } = recordOf(team);
      return { id: stringOf(id), name: stringOf(name) ?? "", isPrimary: primary === true };
    }),
    isArchived: owner.archived === true,
  };
}

function shapeStage(value: JsonValue): JsonRecord {
  const stage = recordOf(value);
  const metadata = recordOf(stage.metadata);
  const probability = Number(stringOf(metadata.probability) ?? Number.NaN);
  const closed = stringOf(metadata.isClosed) ?? stringOf(metadata.ticketState);
  return {
    id: stringOf(stage.id),
    label: stringOf(stage.label) ?? "",
    order: numberOf(stage.displayOrder),
    probability: Number.isFinite(probability) ? probability : null,
    isClosed: closed === null ? null : closed === "true" || closed === "CLOSED",
  };
}

export function shapePipeline(value: JsonValue | undefined): JsonRecord {
  const pipeline = recordOf(value);
  return {
    id: stringOf(pipeline.id),
    label: stringOf(pipeline.label) ?? "",
    order: numberOf(pipeline.displayOrder),
    stages: listOf(pipeline.stages)
      .map(shapeStage)
      .sort((a, b) => (numberOf(a.order) ?? 0) - (numberOf(b.order) ?? 0)),
  };
}
