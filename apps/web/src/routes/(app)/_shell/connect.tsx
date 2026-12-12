import { createFileRoute } from "@tanstack/react-router";

import { ConnectCard, ConnectionsCard } from "~/components/app/mcp-cards";
import { PageBody, PageHeader } from "~/components/app/page";
import { getMcpConnections } from "~/lib/mcp/functions";

export const Route = createFileRoute("/(app)/_shell/connect")({
  loader: () => getMcpConnections(),
  component: Connect,
});

function Connect() {
  const { serverUrl, connections } = Route.useLoaderData();
  return (
    <>
      <PageHeader title="Connect" className="max-w-[720px]" />
      <PageBody className="max-w-[720px]">
        <ConnectCard serverUrl={serverUrl} />
        <ConnectionsCard connections={connections} />
      </PageBody>
    </>
  );
}
