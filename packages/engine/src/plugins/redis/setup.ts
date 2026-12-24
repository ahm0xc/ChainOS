import type { SetupDefinition } from "../setup.ts";

export const redisSetup: SetupDefinition = {
  steps: [
    {
      title: "Find your connection URL",
      body: "On **Upstash**, open the database and copy the URL that starts with `rediss://` from its connection details. Copy only the URL, not the `redis-cli` command.",
      link: { label: "Open the Upstash console", url: "https://console.upstash.com/redis" },
    },
    {
      title: "Or use Redis Cloud",
      body: "Open the database, choose **Connect** and copy the public endpoint. Write it as `redis://default:password@host:port`, or `rediss://` if TLS is on.",
      link: { label: "Open Redis Cloud", url: "https://cloud.redis.io" },
    },
    {
      title: "Or use your own server",
      body: "Write it as `redis://username:password@host:6379/0`, leaving out what you do not use. Ports below 1024 are not allowed. A Redis on a private network or on the same machine only works on a self-hosted ChainOS with `ALLOW_PRIVATE_NETWORK=true`.",
    },
    {
      title: "Paste the URL",
      body: "Paste it into **Connection URL**. Percent-encode characters such as `@`, `#`, `/` and `?` in the password.",
    },
  ],
};
