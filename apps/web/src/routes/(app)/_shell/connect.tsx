import { createFileRoute } from "@tanstack/react-router";

import {
  ActivityCard,
  ActivityCardSkeleton,
  ConnectCard,
  ConnectionsCard,
} from "~/components/app/mcp-cards";
import { PageBody, PageHeader } from "~/components/app/page";
import { getMcpActivity, getMcpConnections } from "~/lib/mcp/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";

export const Route = createFileRoute("/(app)/_shell/connect")({
  loader: () =>
    streamed(async () => {
      const [connect, activity] = await Promise.all([getMcpConnections(), getMcpActivity()]);
      return { connect, activity };
    }),
  component: Connect,
  pendingComponent: ConnectPending,
});

function ConnectPage({
  data,
}: {
  data?: {
    connect: Awaited<ReturnType<typeof getMcpConnections>>;
    activity: Awaited<ReturnType<typeof getMcpActivity>>;
  };
}) {
  return (
    <>
      <PageHeader title="Connect" className="max-w-[720px]" />
      <PageBody className="max-w-[720px]">
        <ConnectCard serverUrl={data?.connect.serverUrl} />
        <ConnectionsCard connections={data?.connect.connections} />
        {data ? <ActivityCard {...data.activity} /> : <ActivityCardSkeleton />}
      </PageBody>
    </>
  );
}

function Connect() {
  const data = useStreamed(Route.useLoaderData());

  return <ConnectPage data={data} />;
}

function ConnectPending() {
  return <ConnectPage />;
}
