import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import {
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
} from '@phosphor-icons/react'
import { useState } from 'react'
import type { ComponentType } from 'react'

import { NewProjectDialog } from '~/components/app/new-project-dialog'
import { NewWorkflowDialog } from '~/components/app/new-workflow-dialog'
import { Avatar, AvatarFallback, AvatarImage } from '~/components/ui/avatar'
import { Button } from '~/components/ui/button'
import { ChainosLogo } from '~/components/ui/chainos-logo'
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
} from '~/components/ui/dropdown-menu'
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
} from '~/components/ui/sidebar'
import { useCreateWorkflow } from '~/hooks/use-create-workflow'
import { setTheme, useTheme } from '~/hooks/use-theme'
import { authClient } from '~/lib/auth/client'
import type { Theme } from '~/hooks/use-theme'

type NavItem = {
  title: string
  to: '/' | '/projects' | '/workflows' | '/runs'
  icon: ComponentType<{ className?: string; weight?: 'fill' }>
  exact?: boolean
}

const navItems: NavItem[] = [
  { title: 'Overview', to: '/', icon: HouseSimpleIcon, exact: true },
  { title: 'Projects', to: '/projects', icon: SquaresFourIcon },
  { title: 'Workflows', to: '/workflows', icon: GraphIcon },
  { title: 'Runs', to: '/runs', icon: PlayIcon },
]

const themeOptions: {
  value: Theme
  label: string
  icon: ComponentType<{ className?: string; weight?: 'fill' }>
}[] = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
]

type AppSidebarUser = {
  id: string
  name: string
  email: string
}

type AppSidebarProject = {
  id: string
  name: string
  slug: string
}

function avatarUrlOf(userId: string) {
  return `https://api.dicebear.com/11.x/disco/svg?seed=${encodeURIComponent(userId)}`
}

function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

function MainNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          {navItems.map((item) => {
            const isActive = item.exact
              ? pathname === item.to
              : pathname.startsWith(item.to)
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton
                  isActive={isActive}
                  render={<Link to={item.to} />}
                >
                  <item.icon weight="fill" />
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function FooterNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
    <SidebarGroup className="mt-auto">
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith('/connect')}
              render={<Link to="/connect" />}
            >
              <PlugsIcon weight="fill" />
              <span>Connect</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith('/settings')}
              render={<Link to="/settings" />}
            >
              <GearSixIcon weight="fill" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function ThemeSwitcher() {
  const theme = useTheme()

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <PaletteIcon weight="fill" />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => setTheme(value as Theme)}
        >
          {themeOptions.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <option.icon weight="fill" />
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

function UserNav({ user }: { user: AppSidebarUser }) {
  const router = useRouter()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton size="lg" />}
          >
            <Avatar>
              <AvatarImage src={avatarUrlOf(user.id)} alt={user.name} />
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 grow flex-col">
              <span className="truncate text-[13px]/4 font-medium tracking-[-0.01em] text-fg-primary">
                {user.name}
              </span>
              <span className="truncate text-[12px]/4 text-fg-muted">
                {user.email}
              </span>
            </div>
            <CaretUpDownIcon className="size-4 text-fg-muted" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <SparkleIcon weight="fill" />
                What&apos;s new
              </DropdownMenuItem>
              <DropdownMenuItem>
                <LifebuoyIcon weight="fill" />
                Support
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <ThemeSwitcher />
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={async () => {
                await authClient.signOut()
                await router.navigate({ to: '/login' })
              }}
            >
              <SignOutIcon weight="fill" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppSidebar({
  user,
  projects,
  collapsible,
}: {
  user: AppSidebarUser
  projects: AppSidebarProject[]
  collapsible?: 'offcanvas' | 'icon' | 'none'
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [workflowOpen, setWorkflowOpen] = useState(false)
  const [projectOpen, setProjectOpen] = useState(false)
  const { create } = useCreateWorkflow()
  const currentProject = projects.find(
    (project) =>
      pathname === `/p/${project.slug}` ||
      pathname.startsWith(`/p/${project.slug}/`),
  )

  return (
    <>
      <Sidebar collapsible={collapsible}>
        <SidebarHeader>
          <div className="flex h-8 items-center gap-1 pl-2.5 group-data-[collapsible=icon]:pl-0">
            <div className="flex min-w-0 grow items-center gap-2 group-data-[collapsible=icon]:justify-center">
              <ChainosLogo
                className="size-5 shrink-0 text-brand-mark"
                aria-hidden="true"
              />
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
                      void create(currentProject.id)
                      return
                    }
                    setWorkflowOpen(true)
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
          <UserNav user={user} />
        </SidebarFooter>
      </Sidebar>
      <NewWorkflowDialog
        projects={projects}
        open={workflowOpen}
        onOpenChange={setWorkflowOpen}
      />
      <NewProjectDialog open={projectOpen} onOpenChange={setProjectOpen} />
    </>
  )
}
