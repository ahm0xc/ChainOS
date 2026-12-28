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
        const started = Date.now();
        let status: "success" | "error" = "success";
        let failure: string | null = null;
        const logActivity = context.logActivity();
        try {
          const structured = asStructured(await tool.run(context, args));
          return {
            content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
            structuredContent: structured,
          };
        } catch (error) {
          status = "error";
          failure = errorMessage(error);
          return { content: [{ type: "text" as const, text: failure }], isError: true };
        } finally {
          if (await logActivity) {
            await recordActivity({
              userId: context.userId,
              clientId: context.clientId,
              tool: tool.name,
              args,
              status,
              error: failure,
              durationMs: Date.now() - started,
            }).catch((error: unknown) => {
              console.error("Could not record MCP activity", error);
            });
          }
        }
      },
    );
  }
}
