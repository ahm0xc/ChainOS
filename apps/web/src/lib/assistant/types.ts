import type { JsonValue } from "@repo/engine/graph";
import { z } from "zod";

export const contextKinds = ["project", "workflow", "run", "template"] as const;

export const contextItemSchema = z.object({
  kind: z.enum(contextKinds),
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(160),
});

export type ContextItem = z.infer<typeof contextItemSchema>;

export type ToolCallStatus = "pending" | "running" | "success" | "error" | "denied";

export type ToolCallView = {
  id: string;
  name: string;
  title: string;
  arguments: Record<string, JsonValue>;
  status: ToolCallStatus;
  needsApproval: boolean;
};

export type MessageView =
  | { id: string; role: "user"; content: string; context: ContextItem[] }
  | { id: string; role: "assistant"; content: string; toolCalls: ToolCallView[] };

export type AssistantUsage = { used: number; limit: number | null };

export type AssistantEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "usage"; usage: AssistantUsage }
  | { type: "assistant"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; call: ToolCallView }
  | { type: "tool_result"; id: string; status: ToolCallStatus; changed: boolean }
  | { type: "notice"; message: string }
  | { type: "error"; message: string };

export const chatRequestSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message"),
    conversationId: z.string().min(1).max(64).optional(),
    text: z.string().trim().min(1),
    context: z.array(contextItemSchema).max(4).default([]),
  }),
  z.object({
    type: z.literal("decision"),
    conversationId: z.string().min(1).max(64),
    decisions: z.record(z.string().max(64), z.enum(["approve", "deny"])),
  }),
]);

export type ChatRequest = z.infer<typeof chatRequestSchema>;
