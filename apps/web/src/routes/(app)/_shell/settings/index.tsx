import { LetterIcon as LetterBoldIcon } from "@solar-icons/react/bold/letter";
import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { VolumeLoudIcon as VolumeLoudBoldIcon } from "@solar-icons/react/bold/volume-loud";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import { Switch } from "~/components/ui/switch";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { setSoundsEnabled, useSoundsEnabled } from "~/hooks/use-sounds";
import { streamed, useStreamed } from "~/lib/router/streamed";
import {
  getFailureEmails,
  getSettings,
  setFailureEmails,
  updateSettings,
} from "~/lib/settings/functions";
import { settingLimits } from "~/lib/settings/limits";
import type { SettingName } from "~/lib/settings/limits";

export const Route = createFileRoute("/(app)/_shell/settings/")({
  loader: () =>
    streamed(async () => {
      const [settings, failureEmails] = await Promise.all([getSettings(), getFailureEmails()]);
      return { settings, failureEmails };
    }),
  component: Settings,
  pendingComponent: SettingsPending,
});

const fields: { name: SettingName; label: string; help: string; unit: string }[] = [
  {
    name: "runRetentionDays",
    label: "Keep runs for",
    help: "Runs older than this are deleted, along with their step data.",
    unit: "days",
  },
  {
    name: "maxRunsPerWorkflow",
    label: "Runs kept per workflow",
    help: "When a workflow has more than this, its oldest runs are deleted first.",
    unit: "runs",
  },
  {
    name: "stepPayloadLimitKb",
    label: "Step data size",
    help: "Input and output stored for one step. Anything larger is cut off in the run view; the run itself still uses the full data.",
    unit: "KB",
  },
  {
    name: "trashRetentionDays",
    label: "Empty the trash after",
    help: "Projects and workflows in the trash are deleted for good after this long.",
    unit: "days",
  },
];

type FailureEmails = Awaited<ReturnType<typeof getFailureEmails>>;

function EmailsCard({ failureEmails }: { failureEmails?: FailureEmails }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const unavailable = failureEmails?.emailEnabled === false;

  function toggle(enabled: boolean) {
    startTransition(async () => {
      try {
        await setFailureEmails({ data: { enabled } });
        await router.invalidate();
      } catch (error) {
        notifyError("Couldn’t change failure emails", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <LetterBoldIcon />
        <TrayTitle>Emails</TrayTitle>
        <TrayDescription>Sent to the email on your account.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Label htmlFor="setting-failure-emails">Email me when a workflow fails</Label>
            <span
              id="setting-failure-emails-help"
              className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]"
            >
              {unavailable
                ? "Email isn’t set up on this server, so no emails can be sent."
                : "Repeated failures are grouped, so you get a few emails per problem, not one per run."}
            </span>
          </div>
          {failureEmails ? (
            <Switch
              id="setting-failure-emails"
              checked={failureEmails.enabled && !unavailable}
              disabled={pending || unavailable}
              onCheckedChange={toggle}
              aria-describedby="setting-failure-emails-help"
            />
          ) : (
            <Skeleton className="h-[18px] w-8 rounded-full" />
          )}
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

function SoundsCard() {
  const soundsEnabled = useSoundsEnabled();

  return (
    <Tray>
      <TrayHeader>
        <VolumeLoudBoldIcon />
        <TrayTitle>Sounds</TrayTitle>
        <TrayDescription>Saved in this browser only.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Label htmlFor="setting-sounds">Play interface sounds</Label>
            <span
              id="setting-sounds-help"
              className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]"
            >
              Soft clicks on buttons, switches and menus, and a chime when a run finishes.
            </span>
          </div>
          <Switch
            id="setting-sounds"
            checked={soundsEnabled}
            onCheckedChange={setSoundsEnabled}
            aria-describedby="setting-sounds-help"
          />
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

function SettingsPage({
  settings,
  failureEmails,
}: {
  settings?: Awaited<ReturnType<typeof getSettings>>;
  failureEmails?: FailureEmails;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const formData = new FormData(event.currentTarget);
    const next = { ...settings };
    for (const field of fields) {
      const value = Number(formData.get(field.name));
      const { min, max } = settingLimits[field.name];
      if (!Number.isInteger(value) || value < min || value > max) {
        notifyError(
          `${field.label} is out of range`,
          new Error(`Enter a whole number from ${min} to ${max}.`),
        );
        return;
      }
      next[field.name] = value;
    }
    startTransition(async () => {
      try {
        await updateSettings({ data: next });
        await router.invalidate();
        notifySuccess("Settings saved", "They apply to every workflow from now on.");
      } catch (error) {
        notifyError("Couldn’t save your settings", error);
      }
    });
  }

  return (
    <PageBody className="max-w-[720px]">
      <Tray>
        <TrayHeader>
          <SettingsBoldIcon />
          <TrayTitle>Workflow</TrayTitle>
          <TrayDescription>These apply to all your workflows, in every project.</TrayDescription>
        </TrayHeader>
        <TrayPanel>
          <form onSubmit={save} className="flex flex-col" noValidate>
            {fields.map((field) => {
              const { min, max } = settingLimits[field.name];
              return (
                <TrayRow key={field.name} className="flex-row items-center gap-4">
                  <div className="flex min-w-0 grow flex-col gap-0.5">
                    <Label htmlFor={`setting-${field.name}`}>{field.label}</Label>
                    <span
                      id={`setting-${field.name}-help`}
                      className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]"
                    >
                      {field.help} From {min} to {max}.
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {settings ? (
                      <Input
                        id={`setting-${field.name}`}
                        name={field.name}
                        type="number"
                        inputMode="numeric"
                        min={min}
                        max={max}
                        step={1}
                        defaultValue={settings[field.name]}
                        aria-describedby={`setting-${field.name}-help`}
                        className="w-24 text-right tabular-nums"
                      />
                    ) : (
                      <Skeleton className="h-8 w-24" />
                    )}
                    <span className="text-fg-tertiary w-8 text-[13px]/5">{field.unit}</span>
                  </div>
                </TrayRow>
              );
            })}
            <TrayFooter>
              <Button type="submit" disabled={pending || !settings}>
                Save
              </Button>
            </TrayFooter>
          </form>
        </TrayPanel>
      </Tray>
      <EmailsCard failureEmails={failureEmails} />
      <SoundsCard />
    </PageBody>
  );
}

function Settings() {
  const { settings, failureEmails } = useStreamed(Route.useLoaderData());

  return <SettingsPage settings={settings} failureEmails={failureEmails} />;
}

function SettingsPending() {
  return <SettingsPage />;
}
