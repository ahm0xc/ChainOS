import {
  CaretUpDownIcon,
  ChartLineIcon,
  ClockIcon,
  CubeIcon,
  DatabaseIcon,
  EnvelopeSimpleIcon,
  GearIcon,
  GitBranchIcon,
  HardDrivesIcon,
  HouseIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  PlugIcon,
  PlusIcon,
  QuestionIcon,
  SquaresFourIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"

import { Showcase } from "~/components/design-system/showcase"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Avatar, AvatarFallback } from "~/components/ui/avatar"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card"
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "~/components/ui/chart"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "~/components/ui/code-block"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty"
import { Input } from "~/components/ui/input"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "~/components/ui/item"
import { Label } from "~/components/ui/label"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "~/components/ui/resizable"
import { ScrollArea } from "~/components/ui/scroll-area"
import { Separator } from "~/components/ui/separator"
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
  SidebarProvider,
} from "~/components/ui/sidebar"
import { Skeleton } from "~/components/ui/skeleton"
import { Spinner } from "~/components/ui/spinner"
import { Switch } from "~/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray"

const installCommand = "curl -fsSL https://chainos.dev/install.sh | sudo bash"

const deploys = [
  { day: "Mon", deploys: 12 },
  { day: "Tue", deploys: 18 },
  { day: "Wed", deploys: 9 },
  { day: "Thu", deploys: 24 },
  { day: "Fri", deploys: 21 },
  { day: "Sat", deploys: 4 },
  { day: "Sun", deploys: 6 },
]

const chartConfig = {
  deploys: { label: "Deploys", color: "var(--chart-1)" },
} satisfies ChartConfig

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
] as const

const activity = [
  "Maya deployed shop to web-1",
  "Backup of api-1 finished",
  "Sam invited leo@acme.dev",
  "Security updates installed on stats-1",
  "Certificate renewed for shop.acme.dev",
  "Leo restarted postgres on api-1",
  "edge-1 came back after 2 minutes",
  "Weekly backup check passed",
]

function SurfaceShowcases() {
  return (
    <>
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
              <SquaresFourIcon weight="fill" />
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
              No. The agent reads what is already running and leaves it where
              it is.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="providers">
            <AccordionTrigger>Which providers work?</AccordionTrigger>
            <AccordionContent>
              Any Linux machine you can reach over SSH.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="remove">
            <AccordionTrigger>How do I remove it?</AccordionTrigger>
            <AccordionContent>
              Run the uninstall command. Your apps keep running.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Showcase>

      <Showcase title="Alert" align="stretch" className="justify-center">
        <Alert>
          <InfoIcon weight="fill" />
          <AlertTitle>Updates are waiting on 2 machines</AlertTitle>
          <AlertDescription>
            They install tonight inside your update window.
          </AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <WarningIcon weight="fill" />
          <AlertTitle>stats-1 is almost out of disk</AlertTitle>
          <AlertDescription>
            4% left. Backups stop when it reaches zero.
          </AlertDescription>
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
                <span className="text-[12px]/4 text-fg-muted">{label}</span>
                <span className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary tabular-nums">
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
            <GearIcon weight="fill" />
            <TrayTitle>Workspace</TrayTitle>
            <TrayDescription>
              How the workspace appears to everyone in it.
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            <TrayRow>
              <Label htmlFor="ds-tray-name">Name</Label>
              <Input id="ds-tray-name" defaultValue="Acme" />
            </TrayRow>
            <TrayRow className="flex-row items-center gap-3.5">
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-[7px] bg-surface-badge text-fg-tertiary shadow-tile">
                <EnvelopeSimpleIcon className="size-4" />
              </span>
              <div className="flex min-w-0 grow flex-col">
                <span className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
                  Email alerts
                </span>
                <span className="text-[12.5px]/[18px] text-fg-tertiary">
                  To owners and admins
                </span>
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
                <TableCell className="font-medium text-fg-primary">
                  {project.name}
                </TableCell>
                <TableCell>{project.stack}</TableCell>
                <TableCell>{project.machine}</TableCell>
                <TableCell className="font-mono text-[12px]/5">
                  {project.domain}
                </TableCell>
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
              <HardDrivesIcon weight="fill" />
            </EmptyMedia>
            <EmptyTitle>No machines yet</EmptyTitle>
            <EmptyDescription>
              Run one command on a Linux server you already have.
            </EmptyDescription>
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

      <Showcase title="Loading" align="stretch" className="justify-center">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex grow flex-col gap-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
        <Skeleton className="h-16 w-full" />
        <div className="flex items-center gap-2 text-[13px]/5 text-fg-tertiary">
          <Spinner />
          Looking for running services
        </div>
      </Showcase>

      <Showcase title="Chart" span={2} align="stretch" className="justify-center">
        <div className="flex items-baseline justify-between">
          <span className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
            Deploys this week
          </span>
          <span className="text-[12px]/4 text-fg-muted">94 in total</span>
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
                <div className="flex items-center gap-2.5 py-2.5 text-[13px]/5 text-fg-secondary">
                  <ClockIcon
                    weight="fill"
                    className="size-4 shrink-0 text-fg-tertiary"
                  />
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
            <div className="flex h-full items-center justify-center text-[13px]/5 text-fg-tertiary">
              Services
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={60}>
            <div className="flex h-full items-center justify-center bg-surface-well text-[13px]/5 text-fg-tertiary">
              Logs
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Showcase>

      <Showcase title="Collapsible" align="stretch" className="justify-center">
        <Collapsible defaultOpen className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
              3 services found on web-1
            </span>
            <CollapsibleTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label="Toggle" />
              }
            >
              <CaretUpDownIcon />
            </CollapsibleTrigger>
          </div>
          <div className="rounded-[7px] border-[0.5px] border-edge-control px-2.5 py-1.5 font-mono text-[12px]/5 text-fg-secondary">
            nginx
          </div>
          <CollapsibleContent className="flex flex-col gap-2">
            <div className="rounded-[7px] border-[0.5px] border-edge-control px-2.5 py-1.5 font-mono text-[12px]/5 text-fg-secondary">
              postgres
            </div>
            <div className="rounded-[7px] border-[0.5px] border-edge-control px-2.5 py-1.5 font-mono text-[12px]/5 text-fg-secondary">
              redis
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Showcase>

      <Showcase title="Sidebar" span={3} align="stretch" className="p-0">
        <SidebarProvider className="h-[520px] min-h-0">
          <Sidebar collapsible="none" className="border-r-[0.5px] border-edge">
            <SidebarHeader>
              <div className="flex h-8 items-center gap-3 px-2.5">
                <CubeIcon weight="fill" className="size-[18px]" />
                <span className="text-[14px]/5 font-medium tracking-[-0.015em]">
                  Chainos
                </span>
              </div>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton isActive>
                        <HouseIcon weight="fill" />
                        <span>Home</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <SquaresFourIcon weight="fill" />
                        <span>Projects</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <HardDrivesIcon weight="fill" />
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
                        <ChartLineIcon weight="fill" />
                        <span>Monitors</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <ClockIcon weight="fill" />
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
                        <QuestionIcon weight="fill" />
                        <span>Help</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton>
                        <GearIcon weight="fill" />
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
                  <span className="truncate text-[13px]/4 font-medium tracking-[-0.01em] text-fg-primary">
                    sam
                  </span>
                  <span className="truncate text-[12px]/4 text-fg-muted">
                    sam@acme.dev
                  </span>
                </div>
                <CaretUpDownIcon className="size-4 text-fg-muted" />
              </div>
            </SidebarFooter>
          </Sidebar>
          <SidebarInset className="min-w-0">
            <header className="flex h-14 shrink-0 items-center gap-2.5 border-b-[0.5px] border-edge pr-4 pl-5">
              <span className="text-[13px]/5 text-fg-tertiary">Acme</span>
              <span className="text-fg-faint">/</span>
              <span className="grow text-[13px]/5 font-medium text-fg-primary">
                Home
              </span>
              <Button variant="secondary" className="max-sm:hidden">
                <MagnifyingGlassIcon data-icon="inline-start" />
                Search
              </Button>
              <Button>
                <PlusIcon data-icon="inline-start" />
                New project
              </Button>
            </header>
            <div className="flex grow flex-col items-center justify-center gap-1 p-6 text-center">
              <span className="text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
                Welcome to Chainos
              </span>
              <span className="max-w-[44ch] text-[13px]/5 font-medium tracking-[-0.005em] text-pretty text-fg-muted">
                Start with a project: an app and what it uses, like its
                database and cache. Then connect the machine it runs on.
              </span>
            </div>
          </SidebarInset>
        </SidebarProvider>
      </Showcase>
    </>
  )
}

export { SurfaceShowcases }
