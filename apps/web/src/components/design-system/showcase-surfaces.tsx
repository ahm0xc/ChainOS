import { BoxIcon as BoxBoldIcon } from "@solar-icons/react/bold/box";
import { ClockCircleIcon as ClockCircleBoldIcon } from "@solar-icons/react/bold/clock-circle";
import { DangerTriangleIcon as DangerTriangleBoldIcon } from "@solar-icons/react/bold/danger-triangle";
import { FolderIcon as FolderBoldIcon } from "@solar-icons/react/bold/folder";
import { GraphUpIcon as GraphUpBoldIcon } from "@solar-icons/react/bold/graph-up";
import { HomeIcon as HomeBoldIcon } from "@solar-icons/react/bold/home";
import { InfoCircleIcon as InfoCircleBoldIcon } from "@solar-icons/react/bold/info-circle";
import { QuestionCircleIcon as QuestionCircleBoldIcon } from "@solar-icons/react/bold/question-circle";
import { ServerIcon as ServerBoldIcon } from "@solar-icons/react/bold/server";
import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { AddIcon } from "@solar-icons/react/outline/add";
import { ChevronsUpDownIcon } from "@solar-icons/react/outline/chevrons-up-down";
import { DatabaseIcon } from "@solar-icons/react/outline/database";
import { GitBranchIcon } from "@solar-icons/react/outline/git-branch";
import { LetterIcon } from "@solar-icons/react/outline/letter";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { PlugIcon } from "@solar-icons/react/outline/plug";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";

import { Showcase } from "~/components/design-system/showcase";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "~/components/ui/chart";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "~/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "~/components/ui/item";
import { Label } from "~/components/ui/label";
import { Markdown } from "~/components/ui/markdown";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Separator } from "~/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarPanel,
  SidebarProvider,
} from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { Step, StepDescription, StepTitle, Steps } from "~/components/ui/steps";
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
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";

const installCommand = "curl -fsSL https://chainos.run/install.sh | sudo bash";

const deploys = [
  { day: "Mon", deploys: 12 },
  { day: "Tue", deploys: 18 },
  { day: "Wed", deploys: 9 },
  { day: "Thu", deploys: 24 },
  { day: "Fri", deploys: 21 },
  { day: "Sat", deploys: 4 },
  { day: "Sun", deploys: 6 },
];

const chartConfig = {
  deploys: { label: "Deploys", color: "var(--chart-1)" },
} satisfies ChartConfig;

const projects = [
  {
    name: "Shop",
    stack: "Postgres, Redis",
    machine: "web-1",
    domain: "shop.acme.dev",
    status: "Live",
    variant: "success",
  },
  {
    name: "API",
    stack: "Postgres, Redis +1",
    machine: "api-1",
    domain: "api.acme.dev",
    status: "Deploying",
    variant: "info",
  },
  {
    name: "Analytics",
    stack: "ClickHouse",
    machine: "stats-1",
    domain: "stats.acme.dev",
    status: "Pending",
    variant: "warning",
  },
  {
    name: "Status page",
    stack: "None",
    machine: "edge-1",
    domain: "status.acme.dev",
    status: "Down",
    variant: "destructive",
  },
] as const;

const activity = [
  "Maya deployed shop to web-1",
  "Backup of api-1 finished",
  "Sam invited leo@acme.dev",
  "Security updates installed on stats-1",
  "Certificate renewed for shop.acme.dev",
  "Leo restarted postgres on api-1",
  "edge-1 came back after 2 minutes",
  "Weekly backup check passed",
];

function SurfaceShowcases() {
  return (
    <>
      <Showcase title="Markdown" span={2} align="stretch">
        <Markdown>
          {`## Share a workflow

Imported workflows arrive as **drafts**. Check the [hosts](https://chainos.run) and code before adding keys.

- Plugins the workflow needs
- Secrets such as \`SLACK_TOKEN\`

![Architecture diagram](https://chainos.run/og.png)`}
        </Markdown>
      </Showcase>
      <Showcase title="Tabs" align="stretch" className="justify-center gap-6">
        <Tabs defaultValue="okta">
          <TabsList>
            <TabsTrigger value="okta">Okta</TabsTrigger>
            <TabsTrigger value="entra">Entra ID</TabsTrigger>
            <TabsTrigger value="google">Google</TabsTrigger>
          </TabsList>
          <TabsContent value="okta" className="text-fg-tertiary">
            Paste the SCIM base URL into your Okta app.
          </TabsContent>
          <TabsContent value="entra" className="text-fg-tertiary">
            Add Chainos as an enterprise application.
          </TabsContent>
          <TabsContent value="google" className="text-fg-tertiary">
            Turn on auto-provisioning in the admin console.
          </TabsContent>
        </Tabs>
        <Tabs defaultValue="all">
          <TabsList variant="line">
            <TabsTrigger value="all">
              <FolderBoldIcon />
              All projects
            </TabsTrigger>
            <TabsTrigger value="production">
              <GitBranchIcon />
              Production
            </TabsTrigger>
            <TabsTrigger value="staging">
              <GitBranchIcon />
              Staging
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </Showcase>

      <Showcase title="Accordion" align="stretch" className="justify-center">
        <Accordion defaultValue={["move"]}>
          <AccordionItem value="move">
            <AccordionTrigger>Does anything on my server move?</AccordionTrigger>
            <AccordionContent>
              No. The agent reads what is already running and leaves it where it is.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="providers">
            <AccordionTrigger>Which providers work?</AccordionTrigger>
            <AccordionContent>Any Linux machine you can reach over SSH.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="remove">
            <AccordionTrigger>How do I remove it?</AccordionTrigger>
            <AccordionContent>Run the uninstall command. Your apps keep running.</AccordionContent>
          </AccordionItem>
        </Accordion>
      </Showcase>

      <Showcase title="Alert" align="stretch" className="justify-center">
        <Alert>
          <InfoCircleBoldIcon />
          <AlertTitle>Updates are waiting on 2 machines</AlertTitle>
          <AlertDescription>They install tonight inside your update window.</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <DangerTriangleBoldIcon />
          <AlertTitle>stats-1 is almost out of disk</AlertTitle>
          <AlertDescription>4% left. Backups stop when it reaches zero.</AlertDescription>
        </Alert>
        <Alert
          variant="promo"
          className="aspect-[5/4] bg-[url(/images/new-version-banner.webp)] bg-cover"
        >
          <div className="flex h-full flex-col items-start justify-between">
            <div className="flex flex-col gap-0.5">
              <ChainosLogo className="mb-2 size-6" aria-hidden="true" />
              <AlertTitle>Update available</AlertTitle>
              <AlertDescription>ChainOS v0.2.0 is out. You&apos;re on v0.1.9.</AlertDescription>
            </div>
            <Button variant="promo" size="xs">
              Upgrade guide
            </Button>
          </div>
        </Alert>
      </Showcase>

      <Showcase title="Card" align="stretch" className="justify-center">
        <Card>
          <CardHeader>
            <CardTitle>web-1</CardTitle>
            <CardDescription>Hetzner · Frankfurt</CardDescription>
            <CardAction>
              <Badge variant="success">Live</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-3">
            {[
              ["CPU", "24%"],
              ["Memory", "61%"],
              ["Disk", "48%"],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <span className="text-fg-muted text-[12px]/4">{label}</span>
                <span className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em] tabular-nums">
                  {value}
                </span>
              </div>
            ))}
          </CardContent>
          <CardFooter className="justify-end">
            <Button variant="secondary" size="sm">
              Open machine
            </Button>
          </CardFooter>
        </Card>
      </Showcase>

      <Showcase title="Tray" span={2} align="stretch" className="p-4">
        <Tray>
          <TrayHeader>
            <SettingsBoldIcon />
            <TrayTitle>Workspace</TrayTitle>
            <TrayDescription>How the workspace appears to everyone in it.</TrayDescription>
          </TrayHeader>
          <TrayPanel>
            <TrayRow>
              <Label htmlFor="ds-tray-name">Name</Label>
              <Input id="ds-tray-name" defaultValue="Acme" />
            </TrayRow>
            <TrayRow className="flex-row items-center gap-3.5">
              <span className="bg-surface-badge text-fg-tertiary shadow-tile flex size-[30px] shrink-0 items-center justify-center rounded-[7px]">
                <LetterIcon className="size-4" />
              </span>
              <div className="flex min-w-0 grow flex-col">
                <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
                  Email alerts
                </span>
                <span className="text-fg-tertiary text-[12.5px]/[18px]">To owners and admins</span>
              </div>
              <Switch defaultChecked aria-label="Email alerts" />
            </TrayRow>
            <TrayFooter>
              <Button>Save</Button>
            </TrayFooter>
          </TrayPanel>
        </Tray>
      </Showcase>

      <Showcase title="Item" align="stretch" className="justify-center">
        <ItemGroup>
          <Item variant="outline" size="sm">
            <ItemMedia variant="icon">
              <DatabaseIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Postgres 16</ItemTitle>
              <ItemDescription>Backed up 2 hours ago</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button variant="secondary" size="sm">
                Restore
              </Button>
            </ItemActions>
          </Item>
          <Item variant="outline" size="sm">
            <ItemMedia>
              <Avatar>
                <AvatarFallback>MP</AvatarFallback>
              </Avatar>
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Maya Patel</ItemTitle>
              <ItemDescription>maya@acme.dev</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Badge variant="secondary">Owner</Badge>
            </ItemActions>
          </Item>
        </ItemGroup>
      </Showcase>

      <Showcase title="Table" span={2} align="stretch" className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Project</TableHead>
              <TableHead>Stack</TableHead>
              <TableHead>Machine</TableHead>
              <TableHead>Domain</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project) => (
              <TableRow key={project.name}>
                <TableCell className="text-fg-primary font-medium">{project.name}</TableCell>
                <TableCell>{project.stack}</TableCell>
                <TableCell>{project.machine}</TableCell>
                <TableCell className="font-mono text-[12px]/5">{project.domain}</TableCell>
                <TableCell>
                  <Badge variant={project.variant}>{project.status}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Showcase>

      <Showcase title="Empty" align="stretch" className="p-0">
        <Empty className="p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ServerBoldIcon />
            </EmptyMedia>
            <EmptyTitle>No machines yet</EmptyTitle>
            <EmptyDescription>Run one command on a Linux server you already have.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="secondary">
              <PlugIcon data-icon="inline-start" />
              Connect a machine
            </Button>
          </EmptyContent>
        </Empty>
      </Showcase>

      <Showcase title="Code block" span={2} align="stretch" className="justify-center">
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle>Install the agent</CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton value={installCommand} aria-label="Copy" />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockContent>
            <CodeBlockLine>{installCommand}</CodeBlockLine>
            <CodeBlockLine>chainos connect --workspace acme</CodeBlockLine>
            <CodeBlockLine>chainos status</CodeBlockLine>
          </CodeBlockContent>
        </CodeBlock>
      </Showcase>

      <Showcase title="Steps" align="stretch" className="justify-center">
        <Steps>
          <Step>
            <StepTitle>Create a token</StepTitle>
            <StepDescription>It needs read access to the repository.</StepDescription>
            <Button variant="secondary" size="sm">
              Open GitHub
            </Button>
          </Step>
          <Step>
            <StepTitle>Paste it here</StepTitle>
            <StepDescription>The token is shown only once.</StepDescription>
          </Step>
        </Steps>
      </Showcase>

      <Showcase title="Loading" align="stretch" className="justify-center">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex grow flex-col gap-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
        <Skeleton className="h-16 w-full" />
        <div className="text-fg-tertiary flex items-center gap-2 text-[13px]/5">
          <Spinner />
          Looking for running services
        </div>
      </Showcase>

      <Showcase title="Chart" span={2} align="stretch" className="justify-center">
        <div className="flex items-baseline justify-between">
          <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
            Deploys this week
          </span>
          <span className="text-fg-muted text-[12px]/4">94 in total</span>
        </div>
        <ChartContainer config={chartConfig} className="h-44 w-full">
          <BarChart data={deploys} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <Bar dataKey="deploys" fill="var(--color-deploys)" radius={4} />
          </BarChart>
        </ChartContainer>
      </Showcase>

      <Showcase title="Scroll area and separator" align="stretch" className="p-0">
        <ScrollArea className="h-[220px]">
          <div className="flex flex-col px-4 py-2">
            {activity.map((entry, index) => (
              <div key={entry}>
                {index > 0 && <Separator />}
                <div className="text-fg-secondary flex items-center gap-2.5 py-2.5 text-[13px]/5">
                  <ClockCircleBoldIcon className="text-fg-tertiary size-4 shrink-0" />
                  {entry}
                </div>
              </div>
            ))}
          </div>
        </ScrollArea>
      </Showcase>

      <Showcase title="Resizable" span={2} align="stretch" className="p-0">
        <ResizablePanelGroup orientation="horizontal" className="min-h-[220px]">
          <ResizablePanel defaultSize={40}>
            <div className="text-fg-tertiary flex h-full items-center justify-center text-[13px]/5">
              Services
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={60}>
            <div className="bg-surface-well text-fg-tertiary flex h-full items-center justify-center text-[13px]/5">
              Logs
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Showcase>

      <Showcase title="Collapsible" align="stretch" className="justify-center">
        <Collapsible defaultOpen className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              3 services found on web-1
            </span>
            <CollapsibleTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="Toggle" />}
            >
              <ChevronsUpDownIcon />
            </CollapsibleTrigger>
          </div>
          <div className="border-edge-control text-fg-secondary rounded-[7px] border-[0.5px] px-2.5 py-1.5 font-mono text-[12px]/5">
            nginx
          </div>
          <CollapsibleContent className="flex flex-col gap-2">
            <div className="border-edge-control text-fg-secondary rounded-[7px] border-[0.5px] px-2.5 py-1.5 font-mono text-[12px]/5">
              postgres
            </div>
            <div className="border-edge-control text-fg-secondary rounded-[7px] border-[0.5px] px-2.5 py-1.5 font-mono text-[12px]/5">
              redis
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Showcase>

      <Showcase title="Sidebar" span={3} align="stretch" className="p-0">
        <SidebarProvider className="h-[520px] min-h-0">
          <Sidebar variant="floating" collapsible="none">
            <SidebarHeader>
              <div className="flex h-8 items-center gap-3 px-2.5">
                <BoxBoldIcon className="size-[18px]" />
                <span className="text-[14px]/5 font-medium tracking-[-0.015em]">Chainos</span>
              </div>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton isActive>
                        <HomeBoldIcon />
                        <span>Home</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <FolderBoldIcon />
                        <span>Projects</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <ServerBoldIcon />
                        <span>Machines</span>
                      </SidebarMenuButton>
                      <SidebarMenuSub>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton>Services</SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton>Updates</SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton>Backups</SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      </SidebarMenuSub>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <GraphUpBoldIcon />
                        <span>Monitors</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <ClockCircleBoldIcon />
                        <span>Activity</span>
                      </SidebarMenuButton>
                      <SidebarMenuBadge>7</SidebarMenuBadge>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              <SidebarGroup>
                <SidebarGroupLabel>Other</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <QuestionCircleBoldIcon />
                        <span>Help</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <SettingsBoldIcon />
                        <span>Settings</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
            <SidebarFooter>
              <div className="flex items-center gap-2 px-1.5 py-1">
                <Avatar>
                  <AvatarFallback>SA</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 grow flex-col">
                  <span className="text-fg-primary truncate text-[13px]/4 font-medium tracking-[-0.01em]">
                    sam
                  </span>
                  <span className="text-fg-muted truncate text-[12px]/4">sam@acme.dev</span>
                </div>
                <ChevronsUpDownIcon className="text-fg-muted size-4" />
              </div>
            </SidebarFooter>
          </Sidebar>
          <SidebarInset className="min-w-0">
            <header className="border-edge flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] pr-4 pl-5">
              <span className="text-fg-tertiary text-[13px]/5">Acme</span>
              <span className="text-fg-faint">/</span>
              <span className="text-fg-primary grow text-[13px]/5 font-medium">Home</span>
              <Button variant="secondary" className="max-sm:hidden">
                <MagnifierIcon data-icon="inline-start" />
                Search
              </Button>
              <Button>
                <AddIcon data-icon="inline-start" />
                New project
              </Button>
            </header>
            <div className="flex grow flex-col items-center justify-center gap-1 p-6 text-center">
              <span className="text-fg-primary text-[16px]/6 font-medium tracking-[-0.015em]">
                Welcome to Chainos
              </span>
              <span className="text-fg-muted max-w-[44ch] text-[13px]/5 font-medium tracking-[-0.005em] text-pretty">
                Start with a project: an app and what it uses, like its database and cache. Then
                connect the machine it runs on.
              </span>
            </div>
          </SidebarInset>
          <SidebarPanel>
            <header className="border-edge flex h-14 shrink-0 items-center border-b-[0.5px] px-5">
              <span className="text-fg-primary text-[13px]/5 font-medium">Details</span>
            </header>
            <p className="text-fg-tertiary p-5 text-[13px]/5">
              A right panel sits beside the page as its own island and scrolls separately.
            </p>
          </SidebarPanel>
        </SidebarProvider>
      </Showcase>
    </>
  );
}

export { SurfaceShowcases };
