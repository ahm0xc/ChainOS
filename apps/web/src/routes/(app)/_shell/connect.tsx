import { createFileRoute } from "@tanstack/react-router";

import { ConnectCard, ConnectionsCard } from "~/components/app/mcp-cards";
import { PageBody, PageHeader } from "~/components/app/page";
import { getMcpConnections } from "~/lib/mcp/functions";

export const Route = createFileRoute("/(app)/_shell/connect")({
  loader: () => getMcpConnections(),
  component: Connect,
  pendingComponent: ConnectPending,
});

function ConnectPage({ data }: { data?: Awaited<ReturnType<typeof getMcpConnections>> }) {
  return (
    <>
      <PageHeader title="Connect" className="max-w-[720px]" />
      <PageBody className="max-w-[720px]">
        <ConnectCard serverUrl={data?.serverUrl} />
        <ConnectionsCard connections={data?.connections} />
      </PageBody>
    </>
  );
}

function Connect() {
  const data = Route.useLoaderData();

  return <ConnectPage data={data} />;
}

function ConnectPending() {
  return <ConnectPage />;
}
