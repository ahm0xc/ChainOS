import { AddIcon } from "@solar-icons/react/outline/add";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";
import { CopyIcon } from "@solar-icons/react/outline/copy";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { PlugIcon } from "@solar-icons/react/outline/plug";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { useState } from "react";

import { Showcase } from "~/components/design-system/showcase";
import { Avatar, AvatarFallback, AvatarGroup } from "~/components/ui/avatar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ButtonGroup } from "~/components/ui/button-group";
import { Checkbox } from "~/components/ui/checkbox";
import { CodeInput } from "~/components/ui/code-input";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "~/components/ui/combobox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "~/components/ui/input-group";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "~/components/ui/input-otp";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Label } from "~/components/ui/label";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { OptionSelect } from "~/components/ui/option-select";
import { PasswordInput } from "~/components/ui/password-input";
import { ProgressRing } from "~/components/ui/progress-ring";
import { ScribbleNote } from "~/components/ui/scribble-note";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Slider } from "~/components/ui/slider";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { expressionExtensions } from "~/lib/expressions/editor";
import type { ScopeSource } from "~/lib/expressions/scope";

const roles = [
  { label: "Owner", value: "owner" },
  { label: "Admin", value: "admin" },
  { label: "Member", value: "member" },
  { label: "Viewer", value: "viewer" },
];

const regions = ["Frankfurt", "Helsinki", "London", "New York", "Singapore", "Sydney"];

function RoleSelect() {
  const [role, setRole] = useState("member");
  return <OptionSelect ariaLabel="Role" value={role} options={roles} onChange={setRole} />;
}

const demoScope: ScopeSource = {
  get: () => ({
    roots: {
      trigger: {
        type: "object",
        description: "What started this run.",
        fields: {
          email: {
            type: "string",
            description: "The value submitted for Email.",
            example: "sam@acme.dev",
          },
          seats: { type: "number", description: "The value submitted for Seats.", example: 12 },
        },
      },
      nodes: {
        type: "object",
        description: "The output of every node that ran before this one.",
        fields: {
          http_1: {
            type: "object",
            description: "The output of HTTP Request.",
            fields: {
              status: {
                type: "number",
                description: "The HTTP status code of the response.",
                example: 200,
                seen: true,
              },
              body: {
                type: "object",
                seen: true,
                fields: {
                  items: {
                    type: "list",
                    seen: true,
                    items: {
                      type: "object",
                      seen: true,
                      fields: {
                        id: { type: "number", example: 7, seen: true },
                        title: { type: "string", example: "Deploy the docs", seen: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      secrets: {
        type: "object",
        description: "The project’s secrets. Their values stay hidden in run logs.",
        fields: {
          API_KEY: { type: "string", description: "A secret. Its value stays hidden in run logs." },
        },
      },
    },
    functions: [
      {
        name: "today",
        signature: "today()",
        description: "Today’s date as YYYY-MM-DD.",
        returns: { type: "string" },
      },
    ],
    unreachable: {},
  }),
};

const templateDemo = expressionExtensions("template", demoScope);
const codeDemo = expressionExtensions("code", demoScope);

function CodeInputShowcase() {
  const [url, setUrl] = useState("https://api.acme.dev/users/{{ trigger.email }}");
  const [message, setMessage] = useState(
    "{{ nodes.http_1.body.items.length }} tasks are open.\nFirst: {{ nodes.http_1.body.items[0].title }}",
  );
  const [code, setCode] = useState(
    "const open = nodes.http_1.body.items;\nreturn open.map((item) => item.title);",
  );
  return (
    <Showcase title="Code input" span={2} align="stretch" className="justify-center">
      <div className="flex flex-col gap-2">
        <Label>One line, with expressions</Label>
        <CodeInput value={url} onChange={setUrl} extensions={templateDemo} aria-label="URL" />
      </div>
      <div className="flex flex-col gap-2">
        <Label>Wrapped text</Label>
        <CodeInput
          variant="text"
          rows={3}
          value={message}
          onChange={setMessage}
          extensions={templateDemo}
          aria-label="Message"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label>Code</Label>
        <CodeInput
          variant="code"
          className="data-[variant=code]:min-h-24"
          value={code}
          onChange={setCode}
          extensions={codeDemo}
          aria-label="JavaScript"
        />
      </div>
      <CodeInput value="" onChange={() => {}} placeholder="Disabled" disabled />
    </Showcase>
  );
}

function ControlShowcases() {
  return (
    <>
      <Showcase title="Button">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button>
            <AddIcon data-icon="inline-start" />
            New project
          </Button>
          <Button variant="secondary">
            <PlugIcon data-icon="inline-start" />
            Connect machine
          </Button>
          <Button variant="outline">Outline</Button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">
            <TrashBinTrashIcon data-icon="inline-start" />
            Delete
          </Button>
          <Button variant="link">Read the docs</Button>
        </div>
      </Showcase>

      <Showcase title="Button sizes and states">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="xs" variant="secondary">
            Extra small
          </Button>
          <Button size="sm" variant="secondary">
            Small
          </Button>
          <Button variant="secondary">Default</Button>
          <Button size="lg" variant="secondary">
            Large
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="icon-sm" variant="ghost" aria-label="Copy">
            <CopyIcon />
          </Button>
          <Button size="icon" variant="secondary" aria-label="Add">
            <AddIcon />
          </Button>
          <Button disabled>
            <Spinner className="text-current" />
            Saving
          </Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
        </div>
      </Showcase>

      <Showcase title="Button group">
        <ButtonGroup>
          <Button variant="outline">Day</Button>
          <Button variant="outline">Week</Button>
          <Button variant="outline">Month</Button>
        </ButtonGroup>
        <ButtonGroup>
          <Button variant="outline">Deploy</Button>
          <Button variant="outline" size="icon" aria-label="More deploy options">
            <AltArrowDownIcon />
          </Button>
        </ButtonGroup>
      </Showcase>

      <Showcase title="Input" align="stretch" className="justify-center">
        <div className="flex flex-col gap-2">
          <Label htmlFor="ds-name">Name</Label>
          <Input id="ds-name" defaultValue="Acme" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ds-address">Address</Label>
          <Input
            id="ds-address"
            readOnly
            className="text-fg-tertiary font-mono tracking-normal"
            defaultValue="chainos.run/acme"
          />
        </div>
        <Input placeholder="Disabled" disabled />
      </Showcase>

      <Showcase title="Input group" align="stretch" className="justify-center">
        <InputGroup>
          <InputGroupAddon>
            <MagnifierIcon />
          </InputGroupAddon>
          <InputGroupInput placeholder="Search" />
          <InputGroupAddon align="inline-end">
            <Kbd>⌘K</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <InputGroup>
          <InputGroupAddon>
            <InputGroupText>https://</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput placeholder="status.acme.dev" />
        </InputGroup>
        <InputGroup>
          <InputGroupInput readOnly className="font-mono" defaultValue="cos_live_8f2k1x9q" />
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Copy token">
              <CopyIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </Showcase>

      <Showcase title="Password input" align="stretch" className="justify-center">
        <PasswordInput aria-label="Password" defaultValue="correct horse battery" />
      </Showcase>

      <Showcase title="Textarea" align="stretch" className="justify-center">
        <div className="flex flex-col gap-2">
          <Label htmlFor="ds-note">Deploy note</Label>
          <Textarea id="ds-note" className="min-h-24" placeholder="What changed in this release?" />
        </div>
      </Showcase>

      <CodeInputShowcase />

      <Showcase title="Field" align="stretch" className="justify-center">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="ds-email">Email address</FieldLabel>
            <Input id="ds-email" placeholder="sam@company.com" />
            <FieldDescription>They get a link to join. It expires after 7 days.</FieldDescription>
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="ds-domain">Domain</FieldLabel>
            <Input id="ds-domain" aria-invalid defaultValue="acme" />
            <FieldError>Enter a full domain, like acme.dev.</FieldError>
          </Field>
        </FieldGroup>
      </Showcase>

      <Showcase title="Select" align="stretch" className="justify-center">
        <div className="flex flex-col gap-2">
          <Label>Role</Label>
          <Select items={roles} defaultValue="member">
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Role</SelectLabel>
                {roles.map((role) => (
                  <SelectItem key={role.value} value={role.value}>
                    {role.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ds-window">Update window</Label>
          <NativeSelect id="ds-window" className="w-full" defaultValue="night">
            <NativeSelectOption value="any">Any time</NativeSelectOption>
            <NativeSelectOption value="night">Nights only</NativeSelectOption>
            <NativeSelectOption value="weekend">Weekends</NativeSelectOption>
          </NativeSelect>
        </div>
      </Showcase>

      <Showcase title="Option select" align="stretch" className="justify-center">
        <RoleSelect />
      </Showcase>

      <Showcase title="Combobox" align="stretch" className="justify-center">
        <div className="flex flex-col gap-2">
          <Label>Region</Label>
          <Combobox items={regions}>
            <ComboboxInput placeholder="Pick a region" className="w-full" />
            <ComboboxContent>
              <ComboboxEmpty>No region found.</ComboboxEmpty>
              <ComboboxList>
                {(region: string) => (
                  <ComboboxItem key={region} value={region}>
                    {region}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </div>
      </Showcase>

      <Showcase title="Checkbox" align="stretch" className="justify-center">
        <label className="flex items-start gap-3">
          <Checkbox defaultChecked className="mt-0.5" />
          <span className="flex flex-col">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Security updates
            </span>
            <span className="text-fg-tertiary text-[12.5px]/[18px]">
              Install as soon as they are published.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <Checkbox className="mt-0.5" />
          <span className="flex flex-col">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Kernel updates
            </span>
            <span className="text-fg-tertiary text-[12.5px]/[18px]">These need a restart.</span>
          </span>
        </label>
        <label className="flex items-center gap-3">
          <Checkbox disabled />
          <span className="text-fg-faint text-[13px]/5">Managed by policy</span>
        </label>
      </Showcase>

      <Showcase title="Switch" align="stretch" className="justify-center">
        <div className="flex items-center gap-3.5">
          <div className="flex min-w-0 grow flex-col">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Email
            </span>
            <span className="text-fg-tertiary text-[12.5px]/[18px]">To owners and admins</span>
          </div>
          <Switch defaultChecked aria-label="Email alerts" />
        </div>
        <div className="bg-edge-row h-px" />
        <div className="flex items-center gap-3.5">
          <div className="flex min-w-0 grow flex-col">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Weekly summary
            </span>
            <span className="text-fg-tertiary text-[12.5px]/[18px]">Every Monday morning</span>
          </div>
          <Switch aria-label="Weekly summary" />
        </div>
      </Showcase>

      <Showcase title="Slider" align="stretch" className="justify-center gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Label>Alert when disk is above</Label>
            <span className="text-fg-tertiary font-mono text-[12px]/4">80%</span>
          </div>
          <Slider defaultValue={[80]} aria-label="Disk threshold" />
        </div>
        <div className="flex flex-col gap-3">
          <Label>Quiet hours</Label>
          <Slider defaultValue={[25, 70]} aria-label="Quiet hours" />
        </div>
      </Showcase>

      <Showcase title="One-time code">
        <InputOTP maxLength={6}>
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
          </InputOTPGroup>
          <InputOTPSeparator />
          <InputOTPGroup>
            <InputOTPSlot index={3} />
            <InputOTPSlot index={4} />
            <InputOTPSlot index={5} />
          </InputOTPGroup>
        </InputOTP>
        <span className="text-fg-tertiary text-[12.5px]/[18px]">
          Enter the code from your authenticator app.
        </span>
      </Showcase>

      <Showcase title="Badge">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge variant="success">Live</Badge>
          <Badge variant="info">Deploying</Badge>
          <Badge variant="warning">Pending</Badge>
          <Badge variant="destructive">Down</Badge>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge>Pro</Badge>
          <Badge variant="secondary">Owner</Badge>
          <Badge variant="outline">v2.4.1</Badge>
          <Badge variant="secondary" className="h-[18px] rounded-[5px] px-1.5">
            7
          </Badge>
        </div>
      </Showcase>

      <Showcase title="Progress ring">
        <div className="flex items-center gap-6">
          {[
            { value: 42, label: "Runs" },
            { value: 86, label: "Workflows" },
            { value: 100, label: "Concurrent" },
          ].map((ring) => (
            <div key={ring.label} className="flex flex-col items-center gap-2">
              <ProgressRing value={ring.value} size={72} thickness={7}>
                <span className="text-fg-primary text-[13px]/5 font-medium tabular-nums">
                  {ring.value}%
                </span>
              </ProgressRing>
              <span className="text-fg-tertiary text-[12px]/4">{ring.label}</span>
            </div>
          ))}
        </div>
      </Showcase>

      <Showcase title="Scribble note">
        <div className="flex items-center gap-1">
          <Badge variant="secondary">Yearly</Badge>
          <ScribbleNote>2 months free</ScribbleNote>
        </div>
      </Showcase>

      <Showcase title="Avatar and keys">
        <div className="flex items-center gap-4">
          <Avatar size="sm">
            <AvatarFallback>MP</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>SC</AvatarFallback>
          </Avatar>
          <Avatar size="lg">
            <AvatarFallback>LF</AvatarFallback>
          </Avatar>
          <AvatarGroup>
            <Avatar>
              <AvatarFallback>AS</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>MP</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>+3</AvatarFallback>
            </Avatar>
          </AvatarGroup>
        </div>
        <div className="flex items-center gap-3">
          <Kbd>⌘K</Kbd>
          <Kbd>/</Kbd>
          <KbdGroup>
            <Kbd>⇧</Kbd>
            <Kbd>⌘</Kbd>
            <Kbd>P</Kbd>
          </KbdGroup>
          <Button variant="secondary" size="sm">
            Open
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </div>
      </Showcase>
    </>
  );
}

export { ControlShowcases };
