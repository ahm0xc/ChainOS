import { CodeIcon as CodeBoldIcon } from "@solar-icons/react/bold/code";
import { KeyIcon as KeyBoldIcon } from "@solar-icons/react/bold/key";
import { createFileRoute, useRouter } from "@tanstack/react-router";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { NewApiKeyDialog } from "~/components/app/new-api-key-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "~/components/ui/code-block";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { deleteApiKey, getApiKeys } from "~/lib/api-keys/functions";
import { formatDateTime } from "~/lib/format";
import { mcpScopeDetails } from "~/lib/mcp/scopes";
import { streamed, useStreamed } from "~/lib/router/streamed";

const docsUrl = "https://docs.chainos.run/guides/api/overview/";

type ApiKeys = Awaited<ReturnType<typeof getApiKeys>>;

export const Route = createFileRoute("/(app)/_shell/settings/api-keys")({
  loader: () => streamed(getApiKeys()),
  component: ApiKeysRoute,
  pendingComponent: ApiKeysPending,
});

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{children}</p>;
}

function projectsLabel(projects: ApiKeys["keys"][number]["projects"]) {
  if (projects === null) return "All projects";
  if (projects.length === 0) return "No projects left";
  return projects.map((project) => project.name).join(", ");
}

function KeyRow({ apiKey }: { apiKey: ApiKeys["keys"][number] }) {
  const router = useRouter();

  async function remove() {
    try {
      await deleteApiKey({ data: { keyId: apiKey.id } });
      await router.invalidate();
      notifySuccess(`${apiKey.name} deleted`, "Requests that use it are refused from now on.");
    } catch (error) {
      notifyError("Couldn’t delete the API key", error);
    }
  }

  return (
    <TrayRow className="flex-row items-center gap-4">
      <div className="flex min-w-0 grow flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium">{apiKey.name}</span>
          <span className="text-fg-tertiary shrink-0 font-mono text-[12px]/5">
            {apiKey.preview}
          </span>
          {apiKey.isExpired ? <Badge variant="destructive">Expired</Badge> : null}
        </div>
        <div className="flex flex-wrap gap-1">
          {apiKey.scopes.map((scope) => (
            <Badge key={scope} variant="secondary">
              {mcpScopeDetails[scope].title}
            </Badge>
          ))}
        </div>
        <Hint>
          {projectsLabel(apiKey.projects)} · created <TimeAgo timestamp={apiKey.createdAt} /> · last
          used <TimeAgo timestamp={apiKey.lastUsedAt} />
          {apiKey.expiresAt !== null && !apiKey.isExpired
            ? ` · expires ${formatDateTime(apiKey.expiresAt)}`
            : ""}
        </Hint>
      </div>
      <ConfirmDialog
        trigger={<Button variant="secondary">Delete</Button>}
        title={`Delete ${apiKey.name}?`}
        description="Anything that uses this key stops working right away. You can’t undo this."
        confirmLabel="Delete key"
        cancelLabel="Keep key"
        onConfirm={remove}
      />
    </TrayRow>
  );
}

function ApiKeysPage({ data }: { data?: ApiKeys }) {
  const example = data
    ? `curl ${data.apiUrl}/workflows \\\n  -H "Authorization: Bearer $CHAINOS_API_KEY"`
    : "";

  return (
    <PageBody className="max-w-[720px]">
      <Tray>
        <TrayHeader>
          <KeyBoldIcon />
          <TrayTitle>API keys</TrayTitle>
          <TrayDescription>
            Let your own scripts and services manage and run workflows.
          </TrayDescription>
        </TrayHeader>
        <TrayPanel>
          {!data &&
            [0, 1].map((row) => (
              <TrayRow key={row} className="flex-row items-center gap-4">
                <div className="flex min-w-0 grow flex-col gap-1.5">
                  <Skeleton className="my-1 h-3 w-40" />
                  <div className="flex gap-1">
                    <Skeleton className="h-[22px] w-24 rounded-[6px]" />
                    <Skeleton className="h-[22px] w-20 rounded-[6px]" />
                  </div>
                  <Skeleton className="my-[3px] h-3 w-64 max-w-full" />
                </div>
                <Skeleton className="h-8 w-[66px] rounded-[8px]" />
              </TrayRow>
            ))}
          {data?.keys.length === 0 && (
            <TrayRow>
              <Hint>You have no API keys yet.</Hint>
            </TrayRow>
          )}
          {data?.keys.map((apiKey) => (
            <KeyRow key={apiKey.id} apiKey={apiKey} />
          ))}
          <TrayFooter>
            <NewApiKeyDialog
              trigger={<Button disabled={!data}>New API key</Button>}
              projects={data?.projects ?? []}
            />
          </TrayFooter>
        </TrayPanel>
      </Tray>
      <Tray>
        <TrayHeader>
          <CodeBoldIcon />
          <TrayTitle>Use the API</TrayTitle>
          <TrayDescription>Send the key as a Bearer token with every request.</TrayDescription>
        </TrayHeader>
        <TrayPanel>
          <TrayRow className="gap-1.5">
            {data ? (
              <CodeBlock size="sm">
                <CodeBlockActions>
                  <CodeBlockCopyButton value={example} aria-label="Copy the example request" />
                </CodeBlockActions>
                <CodeBlockContent className="pe-10">
                  {example.split("\n").map((line, index) => (
                    <CodeBlockLine key={index}>{line}</CodeBlockLine>
                  ))}
                </CodeBlockContent>
              </CodeBlock>
            ) : (
              <Skeleton className="h-[54px] rounded-[8px]" />
            )}
            <Hint>
              The{" "}
              <a
                href={docsUrl}
                target="_blank"
                rel="noreferrer"
                className="text-brand-strong underline-offset-4 hover:underline"
              >
                API guide
              </a>{" "}
              lists every endpoint.{" "}
              {data ? (
                <>
                  The same list is served as an OpenAPI file at{" "}
                  <a
                    href={`${data.apiUrl}/openapi.json`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-strong underline-offset-4 hover:underline"
                  >
                    {data.apiUrl}/openapi.json
                  </a>
                  .
                </>
              ) : null}
            </Hint>
          </TrayRow>
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}

function ApiKeysRoute() {
  return <ApiKeysPage data={useStreamed(Route.useLoaderData())} />;
}

function ApiKeysPending() {
  return <ApiKeysPage />;
}
