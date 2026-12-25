import type { z } from "zod";

import type {
  ActionDefinition,
  ConfigSchema,
  FieldSpec,
  NodeContext,
  NodeResult,
} from "../contract.ts";
import { withRedis } from "./client.ts";
import type { RedisClient } from "./client.ts";

type Work = (redis: RedisClient) => Promise<NodeResult>;

type Plan<TConfig> = (config: TConfig, context: NodeContext<TConfig>) => Work | Promise<Work>;

export function redisAction<TConfig extends ConfigSchema>({
  plan,
  ...definition
}: Omit<ActionDefinition<TConfig>, "run"> & { plan: Plan<z.output<TConfig>> }) {
  const action: ActionDefinition<TConfig> & { install: "connection" } = {
    ...definition,
    install: "connection",
    run: async (context) => {
      const work = await plan(context.config, context);
      return withRedis(context.net, context.installed, context.signal, work);
    },
  };
  return action as unknown as ActionDefinition & { install: "connection" };
}

export const yesNo = ["no", "yes"] as const;

export const keyField: FieldSpec = {
  kind: "text",
  name: "key",
  label: "Key",
  placeholder: "user:{{ trigger.body.id }}",
};

export const parseJsonField: FieldSpec = {
  kind: "select",
  name: "parseJson",
  label: "Read as JSON",
  help: "Turns a value stored as JSON back into an object or list.",
  options: [
    { value: "no", label: "No" },
    { value: "yes", label: "Yes" },
  ],
};

export function expiryField(help: string): FieldSpec {
  return {
    kind: "text",
    name: "expiresInSeconds",
    label: "Expires in seconds",
    placeholder: "3600",
    help,
  };
}
