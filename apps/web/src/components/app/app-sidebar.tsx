import { Book2Icon as Book2BoldIcon } from "@solar-icons/react/bold/book-2";
import { CardIcon as CardBoldIcon } from "@solar-icons/react/bold/card";
import { ClipboardCheckIcon as ClipboardCheckBoldIcon } from "@solar-icons/react/bold/clipboard-check";
import { FolderIcon as FolderBoldIcon } from "@solar-icons/react/bold/folder";
import { GraphUpIcon as GraphUpBoldIcon } from "@solar-icons/react/bold/graph-up";
import { HelpIcon as HelpBoldIcon } from "@solar-icons/react/bold/help";
import { Home2Icon as Home2BoldIcon } from "@solar-icons/react/bold/home-2";
import { Logout2Icon as Logout2BoldIcon } from "@solar-icons/react/bold/logout-2";
import { MonitorIcon as MonitorBoldIcon } from "@solar-icons/react/bold/monitor";
import { MoonIcon as MoonBoldIcon } from "@solar-icons/react/bold/moon";
import { PaletteIcon as PaletteBoldIcon } from "@solar-icons/react/bold/palette";
import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { PlugIcon as PlugBoldIcon } from "@solar-icons/react/bold/plug";
import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { StarsIcon as StarsBoldIcon } from "@solar-icons/react/bold/stars";
import { SunIcon as SunBoldIcon } from "@solar-icons/react/bold/sun";
import { UserCircleIcon as UserCircleBoldIcon } from "@solar-icons/react/bold/user-circle";
import { UsersGroupRoundedIcon as UsersGroupRoundedBoldIcon } from "@solar-icons/react/bold/users-group-rounded";
import { Widget2Icon as Widget2BoldIcon } from "@solar-icons/react/bold/widget-2";
import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import type { Icon } from "@solar-icons/react/lib/types";
import { AddIcon } from "@solar-icons/react/outline/add";
import { ChevronsUpDownIcon } from "@solar-icons/react/outline/chevrons-up-down";
import { Link, useRouteContext, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { NewProjectDialog } from "~/components/app/new-project-dialog";
import { NewWorkflowDialog } from "~/components/app/new-workflow-dialog";
import { UpdateNotice } from "~/components/app/update-notice";
import { takeAfterLoginPath } from "~/components/templates/after-login";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "~/components/ui/sidebar";
import { toast } from "~/components/ui/toast";
import { useCreateWorkflow } from "~/hooks/use-create-workflow";
import { useGoToShortcuts } from "~/hooks/use-go-to-shortcuts";
import { setTheme, useTheme } from "~/hooks/use-theme";
import type { Theme } from "~/hooks/use-theme";
import type { DeviceAccount, DeviceAccounts } from "~/lib/auth/accounts";
import { authClient } from "~/lib/auth/client";
import { signOutAccount, switchToAccount } from "~/lib/auth/functions";

type NavItem = {
  title: string;
  to: "/" | "/projects" | "/workflows" | "/templates" | "/runs" | "/review-templates";
  icon: Icon;
  exact?: boolean;
};

const navItems: NavItem[] = [
  { title: "Overview", to: "/", icon: Home2BoldIcon, exact: true },
  { title: "Projects", to: "/projects", icon: FolderBoldIcon },
  { title: "Workflows", to: "/workflows", icon: WorkflowBoldIcon },
  { title: "Templates", to: "/templates", icon: Widget2BoldIcon },
  { title: "Runs", to: "/runs", icon: PlayBoldIcon },
];

const adminNavItems: NavItem[] = [
  { title: "Review templates", to: "/review-templates", icon: ClipboardCheckBoldIcon },
];

const themeOptions: {
  value: Theme;
  label: string;
  icon: Icon;
}[] = [
  { value: "light", label: "Light", icon: SunBoldIcon },
  { value: "dark", label: "Dark", icon: MoonBoldIcon },
  { value: "system", label: "System", icon: MonitorBoldIcon },
];

type AppSidebarUser = {
  id: string;
  name: string;
  email: string;
};

type AppSidebarProject = {
  id: string;
  name: string;
  slug: string;
};

function avatarUrlOf(userId: string) {
  return `https://api.dicebear.com/11.x/disco/svg?seed=${encodeURIComponent(userId)}`;
}

function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function MainNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isAdmin = useRouteContext({ from: "/(app)", select: (context) => context.isAdmin });
  const items = isAdmin ? [...navItems, ...adminNavItems] : navItems;

  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const isActive = item.exact ? pathname === item.to : pathname.startsWith(item.to);
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton isActive={isActive} render={<Link to={item.to} />}>
                  <item.icon />
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function FooterNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const billingEnabled = useRouteContext({
    from: "/(app)",
    select: (context) => context.billing.enabled,
  });

  return (
    <SidebarGroup className="mt-auto">
      <SidebarGroupContent className="flex flex-col gap-2">
        <UpdateNotice />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/connect")}
              render={<Link to="/connect" />}
            >
              <PlugBoldIcon />
              <span>Connect</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {billingEnabled && (
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={pathname.startsWith("/usage")}
                render={<Link to="/usage" />}
              >
                <GraphUpBoldIcon />
                <span>Usage</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/settings")}
              render={<Link to="/settings" />}
            >
              <SettingsBoldIcon />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function ThemeSwitcher() {
  const theme = useTheme();

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <PaletteBoldIcon />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          {themeOptions.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <option.icon />
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function AccountSwitcher({ user, accounts }: { user: AppSidebarUser; accounts: DeviceAccounts }) {
  async function switchTo(account: DeviceAccount) {
    try {
      await switchToAccount({ data: { userId: account.id } });
      window.location.assign("/");
    } catch (error) {
      toast.add({
        type: "error",
        title: `Couldn’t switch to ${account.name}`,
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <UsersGroupRoundedBoldIcon />
        Switch account
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        <DropdownMenuRadioGroup
          value={user.id}
          onValueChange={(id) => {
            const account = accounts.others.find((other) => other.id === id);
            if (account) void switchTo(account);
          }}
        >
          {[user, ...accounts.others].map((account) => (
            <DropdownMenuRadioItem key={account.id} value={account.id} size="lg">
              <Avatar>
                <AvatarImage src={avatarUrlOf(account.id)} alt="" />
                <AvatarFallback>{initialsOf(account.name)}</AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px]/4">{account.name}</span>
                <span className="text-fg-muted truncate text-[11px]/3.5">{account.email}</span>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {accounts.canAdd && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              size="lg"
              render={<Link to="/login" search={{ addAccount: true }} reloadDocument />}
            >
              <Avatar>
                <AvatarFallback>
                  <AddIcon className="size-3.5" />
                </AvatarFallback>
              </Avatar>
              Add account
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function UserNav({ user, accounts }: { user: AppSidebarUser; accounts: DeviceAccounts | null }) {
  const router = useRouter();
  const billingEnabled = useRouteContext({
    from: "/(app)",
    select: (context) => context.billing.enabled,
  });
  const others = accounts?.others ?? [];

  async function signOutLastAccount() {
    await authClient.signOut();
    await router.navigate({ to: "/login" });
  }

  async function signOutThisAccount() {
    try {
      await signOutAccount();
      window.location.assign("/");
    } catch (error) {
      toast.add({
        type: "error",
        title: "Couldn’t sign you out",
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" />}>
            <Avatar>
              <AvatarImage src={avatarUrlOf(user.id)} alt={user.name} />
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 grow flex-col">
              <span className="text-fg-primary truncate text-[13px]/4 font-medium tracking-[-0.01em]">
                {user.name}
              </span>
              <span className="text-fg-muted truncate text-[12px]/4">{user.email}</span>
            </div>
            <ChevronsUpDownIcon className="text-fg-muted size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuItem
                render={
                  <a href="https://www.chainos.run/changelog" target="_blank" rel="noreferrer" />
                }
              >
                <StarsBoldIcon />
                What&apos;s new
              </DropdownMenuItem>
              <DropdownMenuItem
                render={<a href="https://www.chainos.run/docs" target="_blank" rel="noreferrer" />}
              >
                <Book2BoldIcon />
                Docs
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <a
                    href="https://github.com/ahm0xc/ChainOS/issues/new/choose"
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                <HelpBoldIcon />
                Support
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link to="/settings/account" />}>
              <UserCircleBoldIcon />
              Account
            </DropdownMenuItem>
            {billingEnabled && (
              <DropdownMenuItem render={<Link to="/settings/billing" />}>
                <CardBoldIcon />
                Billing
              </DropdownMenuItem>
            )}
            <ThemeSwitcher />
            {accounts && <AccountSwitcher user={user} accounts={accounts} />}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => void (others.length > 0 ? signOutThisAccount() : signOutLastAccount())}
            >
              <Logout2BoldIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AppSidebar({
  user,
  accounts,
  projects,
  collapsible,
}: {
  user: AppSidebarUser;
  accounts: DeviceAccounts | null;
  projects: AppSidebarProject[];
  collapsible?: "offcanvas" | "icon" | "none";
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const { create } = useCreateWorkflow();
  useGoToShortcuts();
  const currentProject = projects.find(
    (project) => pathname === `/p/${project.slug}` || pathname.startsWith(`/p/${project.slug}/`),
  );

  useEffect(() => {
    const next = takeAfterLoginPath();
    if (next) window.location.assign(next);
  }, []);

  return (
    <>
      <Sidebar collapsible={collapsible}>
        <SidebarHeader>
          <div className="flex h-8 items-center gap-1 pl-2.5 group-data-[collapsible=icon]:pl-0">
            <div className="flex min-w-0 grow items-center gap-2 group-data-[collapsible=icon]:justify-center">
              <ChainosLogo className="text-brand-mark size-5 shrink-0" aria-hidden="true" />
              <span className="truncate text-[14px]/5 font-medium tracking-[-0.015em] select-none group-data-[collapsible=icon]:hidden">
                Chainos
              </span>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Create"
                    className="group-data-[collapsible=icon]:hidden"
                  />
                }
              >
                <AddIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={projects.length === 0}
                  onClick={() => {
                    if (currentProject) {
                      void create(currentProject.id);
                      return;
                    }
                    setWorkflowOpen(true);
                  }}
                >
                  <WorkflowBoldIcon />
                  New workflow
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setProjectOpen(true)}>
                  <FolderBoldIcon />
                  New project
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <MainNav />
          <FooterNav />
        </SidebarContent>
        <SidebarFooter>
          <UserNav user={user} accounts={accounts} />
        </SidebarFooter>
      </Sidebar>
      <NewWorkflowDialog projects={projects} open={workflowOpen} onOpenChange={setWorkflowOpen} />
      <NewProjectDialog open={projectOpen} onOpenChange={setProjectOpen} />
    </>
  );
}
