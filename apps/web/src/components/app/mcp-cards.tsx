import { ChecklistIcon as ChecklistBoldIcon } from "@solar-icons/react/bold/checklist";
import { PlugIcon as PlugBoldIcon } from "@solar-icons/react/bold/plug";
import { PlugCircleIcon as PlugCircleBoldIcon } from "@solar-icons/react/bold/plug-circle";
import { useRouter } from "@tanstack/react-router";
import { useTransition } from "react";

import { AgentLogo } from "~/components/app/agent-logo";
import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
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
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import { Switch } from "~/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { formatDuration } from "~/lib/format";
import type { getMcpActivity, getMcpConnections } from "~/lib/mcp/functions";
import { revokeMcpConnection, setMcpActivityLog } from "~/lib/mcp/functions";
import { mcpScopeDetails } from "~/lib/mcp/scopes";

type McpConnections = Awaited<ReturnType<typeof getMcpConnections>>["connections"];
type McpActivity = Awaited<ReturnType<typeof getMcpActivity>>;

function Snippet({ label, value }: { label: string; value: string }) {
  return (
    <CodeBlock size="sm">
      <CodeBlockActions>
        <CodeBlockCopyButton value={value} aria-label={`Copy the ${label}`} />
      </CodeBlockActions>
      <CodeBlockContent className="pe-10">
        {value.split("\n").map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{children}</p>;
}

function clientSetups(serverUrl: string) {
  return [
    {
      id: "claude-code",
      label: "Claude Code",
      snippet: `claude mcp add --transport http chainos ${serverUrl}`,
      hint: "Run this, then use /mcp in Claude Code to sign in.",
    },
    {
      id: "codex",
      label: "Codex",
      snippet: `codex mcp add chainos --url ${serverUrl}`,
      hint: "Run this, then codex mcp login chainos to sign in.",
    },
    {
      id: "opencode",
      label: "opencode",
      snippet: JSON.stringify(
        {
          $schema: "https://opencode.ai/config.json",
          mcp: { servers: { chainos: { type: "remote", url: serverUrl } } },
        },
        null,
        2,
      ),
      hint: "Put this in opencode.json, then run opencode mcp auth chainos.",
    },
    {
      id: "cursor",
      label: "Cursor",
      snippet: JSON.stringify({ mcpServers: { chainos: { url: serverUrl } } }, null, 2),
      hint: "Put this in .cursor/mcp.json, then press Connect next to chainos in Cursor settings.",
    },
    {
      id: "other",
      label: "Other apps",
      snippet: serverUrl,
      hint: "Add a remote MCP server with this URL. The app opens Chainos so you can sign in and allow it.",
    },
  ];
}

export function ConnectCard({ serverUrl }: { serverUrl?: string }) {
  const setups = clientSetups(serverUrl ?? "");
  return (
    <Tray>
      <TrayHeader>
        <PlugBoldIcon />
        <TrayTitle>Connect an AI app</TrayTitle>
        <TrayDescription>
          Let Claude Code, Codex, Cursor, opencode or any MCP client build and run your workflows.
        </TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="gap-3">
          <Tabs defaultValue={setups[0]?.id}>
            <TabsList>
              {setups.map((setup) => (
                <TabsTrigger key={setup.id} value={setup.id}>
                  <AgentLogo agent={setup.id} className="size-4" />
                  {setup.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {setups.map((setup) => (
              <TabsContent key={setup.id} value={setup.id} className="flex flex-col gap-1.5">
                {serverUrl ? (
                  <Snippet label={`${setup.label} setup`} value={setup.snippet} />
                ) : (
                  <Skeleton className="h-10 rounded-[10px]" />
                )}
                <Hint>{setup.hint}</Hint>
              </TabsContent>
            ))}
          </Tabs>
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

export function ConnectionsCard({ connections }: { connections?: McpConnections }) {
  const router = useRouter();

  async function revoke(clientId: string, name: string) {
    try {
      await revokeMcpConnection({ data: { clientId } });
      await router.invalidate();
      notifySuccess(
        `${name} disconnected`,
        "It can’t reach your account until you connect it again.",
      );
    } catch (error) {
      notifyError("Couldn’t disconnect the app", error);
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <PlugCircleBoldIcon />
        <TrayTitle>Connected apps</TrayTitle>
        <TrayDescription>Apps you allowed to use your account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {!connections &&
          [0, 1].map((row) => (
            <TrayRow key={row} className="flex-row items-center gap-4">
              <div className="flex min-w-0 grow flex-col gap-1.5">
                <Skeleton className="my-1 h-3 w-28" />
                <div className="flex gap-1">
                  <Skeleton className="h-[22px] w-24 rounded-[6px]" />
                  <Skeleton className="h-[22px] w-20 rounded-[6px]" />
                </div>
                <Skeleton className="my-[3px] h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="h-8 w-[94px] rounded-[8px]" />
            </TrayRow>
          ))}
        {connections?.length === 0 && (
          <TrayRow>
            <Hint>No apps are connected yet.</Hint>
          </TrayRow>
        )}
        {connections?.map((connection) => {
          const name = connection.name || "Unnamed app";
          return (
            <TrayRow key={connection.clientId} className="flex-row items-center gap-4">
              <div className="flex min-w-0 grow flex-col gap-1.5">
                <span className="text-fg-primary truncate text-[13px]/5 font-medium">{name}</span>
                <div className="flex flex-wrap gap-1">
                  {connection.scopes.map((scope) => (
                    <Badge key={scope} variant="secondary">
                      {mcpScopeDetails[scope].title}
                    </Badge>
                  ))}
                </div>
                <Hint>
                  Connected <TimeAgo timestamp={connection.createdAt} /> · last used{" "}
                  <TimeAgo timestamp={connection.lastUsedAt} />
                </Hint>
              </div>
              <ConfirmDialog
                trigger={<Button variant="secondary">Disconnect</Button>}
                title={`Disconnect ${name}?`}
                description="It loses access to your account right away. You can connect it again later."
                confirmLabel="Disconnect"
                cancelLabel="Keep connected"
                onConfirm={() => revoke(connection.clientId, name)}
              />
            </TrayRow>
          );
        })}
      </TrayPanel>
    </Tray>
  );
}

const activityHead = (
  <TableHeader>
    <TableRow>
      <TableHead>Action</TableHead>
      <TableHead>App</TableHead>
      <TableHead>Project</TableHead>
      <TableHead>When</TableHead>
      <TableHead className="text-right">Took</TableHead>
    </TableRow>
  </TableHeader>
);

const skeletonActionWidths = ["w-32", "w-24", "w-36", "w-28", "w-40"];

export function ActivityCardSkeleton() {
  return (
    <Tray>
      <TrayHeader>
        <ChecklistBoldIcon />
        <TrayTitle>App activity</TrayTitle>
        <TrayDescription>What connected apps did in your account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Label>Keep an activity log</Label>
            <Hint>
              Records each action an app takes, without secret values. Kept as long as runs.
            </Hint>
          </div>
          <Skeleton className="h-[18px] w-8 rounded-full" />
        </TrayRow>
        <Table>
          {activityHead}
          <TableBody>
            {skeletonActionWidths.map((width) => (
              <TableRow key={width} className="hover:bg-transparent">
                <TableCell>
                  <Skeleton className={`my-1 h-3 ${width}`} />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-3 w-20" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-3 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-3 w-16" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-3 w-10" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TrayPanel>
    </Tray>
  );
}

export function ActivityCard({ activity, logActivity }: McpActivity) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle(enabled: boolean) {
    startTransition(async () => {
      try {
        await setMcpActivityLog({ data: { enabled } });
        await router.invalidate();
      } catch (error) {
        notifyError("Couldn’t change the activity log", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <ChecklistBoldIcon />
        <TrayTitle>App activity</TrayTitle>
        <TrayDescription>What connected apps did in your account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Label htmlFor="mcp-activity-log">Keep an activity log</Label>
            <Hint>
              Records each action an app takes, without secret values. Kept as long as runs.
            </Hint>
          </div>
          <Switch
            id="mcp-activity-log"
            checked={logActivity}
            disabled={pending}
            onCheckedChange={toggle}
          />
        </TrayRow>
        {activity.length === 0 ? (
          <TrayRow>
            <Hint>{logActivity ? "Nothing yet." : "The log is off."}</Hint>
          </TrayRow>
        ) : (
          <Table>
            {activityHead}
            <TableBody>
              {activity.map((entry) => (
                <TableRow key={entry.id} title={entry.error ?? undefined}>
                  <TableCell className="text-fg-primary font-mono text-[12px]/5">
                    <span className="flex items-center gap-2">
                      {entry.tool}
                      {entry.status === "error" && <Badge variant="destructive">Failed</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate">
                    {entry.clientName || "Unnamed app"}
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate">
                    {entry.projectName ?? "—"}
                  </TableCell>
                  <TableCell className="text-fg-tertiary">
                    <TimeAgo timestamp={entry.createdAt} />
                  </TableCell>
                  <TableCell className="text-right font-mono text-[12px]/5 tabular-nums">
                    {formatDuration(entry.durationMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TrayPanel>
    </Tray>
  );
}
