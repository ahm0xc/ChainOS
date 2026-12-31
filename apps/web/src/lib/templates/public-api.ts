import { templatePayloadOf } from "./payload";
import { getDirectoryTemplate, getSharedTemplate } from "./service";

export function publicJson(
  data: unknown,
  init?: { status?: number; cache?: string; anyOrigin?: boolean },
) {
  return Response.json(data, {
    status: init?.status ?? 200,
    headers: {
      "Cache-Control": init?.cache ?? "no-store",
      ...(init?.anyOrigin ? { "Access-Control-Allow-Origin": "*" } : {}),
    },
  });
}

export function publicTemplateError(message: string, status: number) {
  return publicJson({ error: message }, { status, cache: "no-store" });
}

export async function getPublicTemplatePayload(token: string) {
  const listed = await getDirectoryTemplate(token);
  const found = listed ?? (await getSharedTemplate(token));
  if (!found) return null;
  return {
    ...templatePayloadOf({
      name: found.name,
      summary: found.summary,
      description: found.description,
      category: found.category,
      creatorName: found.creatorName,
      graph: found.graph,
      requirements: found.requirements,
      requirementNotes: found.requirementNotes,
    }),
    creatorId: found.creatorId,
    creatorImage: found.creatorImage,
    updatedAt: found.updatedAt,
    version: found.version,
    importCount: found.importCount,
    isReviewed: found.isReviewed,
  };
}
