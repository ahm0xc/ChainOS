import type { McpServer, ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";

import { recordActivity } from "./activity";
import { errorMessage, toPlainJson } from "./context";
import type { McpContext } from "./context";
import type { McpScope } from "./scopes";

type ObjectSchema = z.ZodObject<z.ZodRawShape>;

export type ToolDefinition<Input extends ObjectSchema = ObjectSchema> = {
  name: string;
  title: string;
  description: string;
  scope: McpScope;
  input: Input;
  annotations?: Omit<ToolAnnotations, "title">;
  run: (context: McpContext, args: z.infer<Input>) => Promise<unknown>;
};

export function defineTool<Input extends ObjectSchema>(definition: ToolDefinition<Input>) {
  return definition as unknown as ToolDefinition;
}

function asStructured(value: unknown): Record<string, unknown> {
  const plain = toPlainJson(value);
  if (plain && typeof plain === "object" && !Array.isArray(plain)) {
    return plain as Record<string, unknown>;
  }
  return { result: plain };
}

export type ToolOutcome =
  | { ok: true; structured: Record<string, unknown> }
  | { ok: false; error: string };

export async function runTool(
  context: McpContext,
  tool: ToolDefinition,
  args: Record<string, unknown>,
): Promise<ToolOutcome> {
  const started = Date.now();
  const logActivity = context.logActivity();
  let outcome: ToolOutcome;
  try {
    outcome = { ok: true, structured: asStructured(await tool.run(context, args)) };
  } catch (error) {
    outcome = { ok: false, error: errorMessage(error) };
  }
  if (await logActivity) {
    await recordActivity({
      userId: context.userId,
      clientId: context.clientId,
      tool: tool.name,
      args,
      status: outcome.ok ? "success" : "error",
      error: outcome.ok ? null : outcome.error,
      durationMs: Date.now() - started,
    }).catch((error: unknown) => {
      console.error("Could not record MCP activity", error);
    });
  }
  return outcome;
}

export function registerTools(server: McpServer, context: McpContext, tools: ToolDefinition[]) {
  for (const tool of tools) {
    if (!context.scopes.has(tool.scope)) continue;
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: { title: tool.title, ...tool.annotations },
      },
      async (args: Record<string, unknown>) => {
        const outcome = await runTool(context, tool, args);
        if (!outcome.ok) {
          return { content: [{ type: "text" as const, text: outcome.error }], isError: true };
        }
        return {
          content: [{ type: "text" as const, text: JSON.stringify(outcome.structured, null, 2) }],
          structuredContent: outcome.structured,
        };
      },
    );
  }
}
