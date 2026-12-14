import {
  BookOpenIcon,
  CaretUpDownIcon,
  FolderSimpleIcon,
  GearSixIcon,
  GraphIcon,
  HouseSimpleIcon,
  LifebuoyIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PlayIcon,
  PlugsIcon,
  PlusIcon,
  SignOutIcon,
  SparkleIcon,
  SquaresFourIcon,
  SunIcon,
  UserSwitchIcon,
} from "@phosphor-icons/react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import type { ComponentType } from "react";

import { NewProjectDialog } from "~/components/app/new-project-dialog";
import { NewWorkflowDialog } from "~/components/app/new-workflow-dialog";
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
import { setTheme, useTheme } from "~/hooks/use-theme";
import type { Theme } from "~/hooks/use-theme";
import type { DeviceAccount, DeviceAccounts } from "~/lib/auth/accounts";
import { authClient } from "~/lib/auth/client";
import { signOutAccount, switchToAccount } from "~/lib/auth/functions";

type NavItem = {
  title: string;
  to: "/" | "/projects" | "/workflows" | "/runs";
  icon: ComponentType<{ className?: string; weight?: "fill" }>;
  exact?: boolean;
};

const navItems: NavItem[] = [
  { title: "Overview", to: "/", icon: HouseSimpleIcon, exact: true },
  { title: "Projects", to: "/projects", icon: SquaresFourIcon },
  { title: "Workflows", to: "/workflows", icon: GraphIcon },
  { title: "Runs", to: "/runs", icon: PlayIcon },
];

const themeOptions: {
  value: Theme;
  label: string;
  icon: ComponentType<{ className?: string; weight?: "fill" }>;
}[] = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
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

  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          {navItems.map((item) => {
            const isActive = item.exact ? pathname === item.to : pathname.startsWith(item.to);
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton isActive={isActive} render={<Link to={item.to} />}>
                  <item.icon weight="fill" />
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

  return (
    <SidebarGroup className="mt-auto">
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/connect")}
              render={<Link to="/connect" />}
            >
              <PlugsIcon weight="fill" />
              <span>Connect</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/settings")}
              render={<Link to="/settings" />}
            >
              <GearSixIcon weight="fill" />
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
        <PaletteIcon weight="fill" />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          {themeOptions.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <option.icon weight="fill" />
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
        <UserSwitchIcon weight="fill" />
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
                  <PlusIcon className="size-3.5" />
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
            <CaretUpDownIcon className="text-fg-muted size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuItem
                render={
                  <a href="https://www.chainos.run/changelog" target="_blank" rel="noreferrer" />
                }
              >
                <SparkleIcon weight="fill" />
                What&apos;s new
              </DropdownMenuItem>
              <DropdownMenuItem
                render={<a href="https://www.chainos.run/docs" target="_blank" rel="noreferrer" />}
              >
                <BookOpenIcon weight="fill" />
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
                <LifebuoyIcon weight="fill" />
                Support
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <ThemeSwitcher />
            {accounts && <AccountSwitcher user={user} accounts={accounts} />}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => void (others.length > 0 ? signOutThisAccount() : signOutLastAccount())}
            >
              <SignOutIcon weight="fill" />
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
  const currentProject = projects.find(
    (project) => pathname === `/p/${project.slug}` || pathname.startsWith(`/p/${project.slug}/`),
  );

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
                <PlusIcon />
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
                  <GraphIcon weight="fill" />
                  New workflow
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setProjectOpen(true)}>
                  <FolderSimpleIcon weight="fill" />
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
