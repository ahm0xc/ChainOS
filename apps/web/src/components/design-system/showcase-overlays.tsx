import { FolderIcon as FolderBoldIcon } from "@solar-icons/react/bold/folder";
import { GlobeIcon as GlobeBoldIcon } from "@solar-icons/react/bold/globe";
import { Logout2Icon as Logout2BoldIcon } from "@solar-icons/react/bold/logout-2";
import { MoonIcon as MoonBoldIcon } from "@solar-icons/react/bold/moon";
import { QuestionCircleIcon as QuestionCircleBoldIcon } from "@solar-icons/react/bold/question-circle";
import { ServerIcon as ServerBoldIcon } from "@solar-icons/react/bold/server";
import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { UserIcon as UserBoldIcon } from "@solar-icons/react/bold/user";
import { UsersGroupRoundedIcon as UsersGroupRoundedBoldIcon } from "@solar-icons/react/bold/users-group-rounded";
import { AddIcon } from "@solar-icons/react/outline/add";
import { CopyIcon } from "@solar-icons/react/outline/copy";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { SquareArrowRightUpIcon } from "@solar-icons/react/outline/square-arrow-right-up";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";

import { Showcase } from "~/components/design-system/showcase";
import { ActionBar, ActionBarActions, ActionBarLabel } from "~/components/ui/action-bar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import { CloseIcon } from "~/components/ui/close-icon";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "~/components/ui/command";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "~/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

function OverlayShowcases() {
  return (
    <>
      <Showcase title="Dialog">
        <Dialog>
          <DialogTrigger render={<Button />}>
            <AddIcon data-icon="inline-start" />
            New project
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New project</DialogTitle>
              <DialogDescription>
                Name it after the app, like Shop or Shop staging. You add what’s in it next.
              </DialogDescription>
            </DialogHeader>
            <Input placeholder="Shop" aria-label="Project name" />
            <DialogFooter>
              <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
              <Button>Create project</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Showcase>

      <Showcase title="Alert dialog">
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="destructive" />}>
            <TrashBinTrashIcon data-icon="inline-start" />
            Delete workspace
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Acme?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes 14 projects and disconnects 6 machines. The machines keep running, but
                Chainos stops managing them. You can’t undo this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep workspace</AlertDialogCancel>
              <AlertDialogAction variant="destructive">Delete workspace</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Showcase>

      <Showcase title="Sheet">
        <Sheet>
          <SheetTrigger render={<Button variant="secondary" />}>Edit machine</SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>web-1</SheetTitle>
              <SheetDescription>Hetzner · Frankfurt · connected 12 days ago</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-4 px-5">
              <div className="flex flex-col gap-2">
                <Label htmlFor="ds-machine-name">Name</Label>
                <Input id="ds-machine-name" defaultValue="web-1" />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="ds-auto-update">Install updates on their own</Label>
                <Switch id="ds-auto-update" defaultChecked />
              </div>
            </div>
            <SheetFooter>
              <Button>Save</Button>
              <SheetClose render={<Button variant="secondary" />}>Cancel</SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </Showcase>

      <Showcase title="Drawer">
        <Drawer>
          <DrawerTrigger render={<Button variant="secondary" />}>Restart service</DrawerTrigger>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Restart postgres?</DrawerTitle>
              <DrawerDescription>
                Connections drop for a few seconds while it comes back.
              </DrawerDescription>
            </DrawerHeader>
            <DrawerFooter>
              <Button>Restart now</Button>
              <DrawerClose render={<Button variant="secondary" />}>Not now</DrawerClose>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      </Showcase>

      <Showcase title="Popover">
        <Popover>
          <PopoverTrigger render={<Button variant="secondary" />}>Share status page</PopoverTrigger>
          <PopoverContent className="w-72">
            <PopoverHeader>
              <PopoverTitle>Public link</PopoverTitle>
              <PopoverDescription>
                Anyone with the link can see uptime, not your machines.
              </PopoverDescription>
            </PopoverHeader>
            <div className="flex gap-2">
              <Input
                readOnly
                className="font-mono"
                defaultValue="status.acme.dev"
                aria-label="Status page address"
              />
              <Button variant="secondary" size="icon" aria-label="Copy link">
                <CopyIcon />
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </Showcase>

      <Showcase title="Tooltip">
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger render={<Button variant="secondary" size="icon" aria-label="Copy" />}>
              <CopyIcon />
            </TooltipTrigger>
            <TooltipContent>Copy install command</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<Button variant="secondary" size="icon" aria-label="Open" />}>
              <SquareArrowRightUpIcon />
            </TooltipTrigger>
            <TooltipContent side="bottom">Open in a new tab</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" />}>Hover me</TooltipTrigger>
            <TooltipContent side="right">Last deploy 4 min ago</TooltipContent>
          </Tooltip>
        </div>
      </Showcase>

      <Showcase title="Dropdown menu">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" />}>
            <UserBoldIcon data-icon="inline-start" />
            Account
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Signed in as sam</DropdownMenuLabel>
              <DropdownMenuItem>
                <UserBoldIcon />
                Account settings
                <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <MoonBoldIcon />
                  Theme
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem>System</DropdownMenuItem>
                  <DropdownMenuItem>Light</DropdownMenuItem>
                  <DropdownMenuItem>Dark</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <UsersGroupRoundedBoldIcon />
                  Switch account
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                  <DropdownMenuRadioGroup defaultValue="sam">
                    <DropdownMenuRadioItem value="sam" size="lg">
                      <Avatar>
                        <AvatarFallback>SC</AvatarFallback>
                      </Avatar>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-[13px]/4">Sam Chen</span>
                        <span className="text-fg-muted truncate text-[11px]/3.5">
                          sam@example.com
                        </span>
                      </div>
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="maya" size="lg">
                      <Avatar>
                        <AvatarFallback>MP</AvatarFallback>
                      </Avatar>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-[13px]/4">Maya Patel</span>
                        <span className="text-fg-muted truncate text-[11px]/3.5">
                          maya@example.com
                        </span>
                      </div>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem size="lg">
                    <Avatar>
                      <AvatarFallback>
                        <AddIcon className="size-3.5" />
                      </AvatarFallback>
                    </Avatar>
                    Add account
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem>
                <GlobeBoldIcon />
                Language
              </DropdownMenuItem>
              <DropdownMenuItem>
                <QuestionCircleBoldIcon />
                Help
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">
              <Logout2BoldIcon />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Showcase>

      <Showcase title="Context menu" align="stretch">
        <ContextMenu>
          <ContextMenuTrigger className="border-edge-strong text-fg-muted flex grow items-center justify-center rounded-[8px] border-[0.5px] border-dashed text-[13px]/5">
            Right-click here
          </ContextMenuTrigger>
          <ContextMenuContent className="w-52">
            <ContextMenuItem>
              <PenIcon />
              Rename
              <ContextMenuShortcut>F2</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem>
              <CopyIcon />
              Duplicate
              <ContextMenuShortcut>⌘D</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive">
              <TrashBinTrashIcon />
              Delete
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </Showcase>

      <Showcase title="Close icon">
        <div className="flex items-center justify-center gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Close">
            <CloseIcon />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Close">
            <CloseIcon />
          </Button>
        </div>
      </Showcase>

      <Showcase title="Toast">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              toast.add({
                type: "success",
                title: "Deployed shop",
                description: "Live on web-1 in 38 seconds.",
              })
            }
          >
            Success
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast.add({
                type: "error",
                title: "Backup didn’t finish",
                description: "stats-1 ran out of disk. Free up 2 GB and retry.",
              })
            }
          >
            Error
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast.add({
                title: "Invite sent",
                description: "sam@company.com has 7 days to join.",
              })
            }
          >
            Neutral
          </Button>
        </div>
      </Showcase>

      <Showcase title="Action bar" span={2}>
        <ActionBar aria-label="Unsaved changes">
          <ActionBarLabel>Unsaved changes</ActionBarLabel>
          <ActionBarActions>
            <Button variant="ghost">Discard</Button>
            <Button variant="secondary">Save draft</Button>
            <Button>Publish</Button>
          </ActionBarActions>
        </ActionBar>
      </Showcase>

      <Showcase title="Command" span={2} align="stretch" className="p-4">
        <Command className="border-edge-card bg-surface-card shadow-card rounded-[10px] border-[0.5px]">
          <CommandInput placeholder="Search projects, machines, settings" />
          <CommandList>
            <CommandEmpty>Nothing matches that.</CommandEmpty>
            <CommandGroup heading="Go to">
              <CommandItem>
                <FolderBoldIcon />
                Projects
                <CommandShortcut>G P</CommandShortcut>
              </CommandItem>
              <CommandItem>
                <ServerBoldIcon />
                Machines
                <CommandShortcut>G M</CommandShortcut>
              </CommandItem>
              <CommandItem>
                <SettingsBoldIcon />
                Settings
                <CommandShortcut>G S</CommandShortcut>
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Actions">
              <CommandItem>
                <AddIcon />
                New project
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </Showcase>
    </>
  );
}

export { OverlayShowcases };
