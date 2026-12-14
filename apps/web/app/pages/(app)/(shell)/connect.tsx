import { useAsyncData } from "@hamur/adapter-react";

import { ConnectCard, ConnectionsCard } from "#app/components/app/mcp-cards";
import { PageBody, PageHeader } from "#app/components/app/page";
import { useLoaded } from "#app/hooks/use-loaded";
import { getMcpConnections } from "#server";

export default function Connect() {
  const { serverUrl, connections } = useLoaded(useAsyncData(getMcpConnections));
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
