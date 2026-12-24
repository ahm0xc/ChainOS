import { definePlugin } from "../contract.ts";
import { withRedis } from "./client.ts";
import { collectionActions } from "./collections.ts";
import { flowActions } from "./flow.ts";
import { keyActions } from "./keys.ts";
import { redisSetup } from "./setup.ts";
import { redisTriggers } from "./triggers.ts";
import { addressOf } from "./url.ts";

export const redisPlugin = definePlugin({
  id: "redis",
  name: "Redis",
  description: "Cache values, run queues, limit rates and react to data in Redis.",
  icon: "Database",
  hosts: [],
  net: { anyHost: true, minPort: 1024 },
  installs: {
    connection: {
      label: "Redis connection",
      description: "Works with Redis, Upstash, Redis Cloud, Valkey and other compatible servers.",
      setupGuide: "/general/plugins/redis/#set-up",
      setup: redisSetup,
      fields: [
        {
          kind: "secret",
          name: "url",
          label: "Connection URL",
          placeholder: "redis://default:password@host:6379/0",
        },
      ],
      test: ({ values, net, signal }) =>
        withRedis(net, values, signal, async (redis) => {
          await redis.send("PING");
          const info = await redis.send("INFO", "server").catch(() => "");
          const version = /redis_version:([^\r\n]+)/.exec(String(info))?.[1];
          const server = version ? `Redis ${version}` : "Redis";
          return `Connected to ${server} at ${addressOf(redis.connection)}.`;
        }),
    },
  },
  triggers: redisTriggers,
  actions: { ...keyActions, ...collectionActions, ...flowActions },
});
