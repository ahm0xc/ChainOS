import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { VolumeLoudIcon as VolumeLoudBoldIcon } from "@solar-icons/react/bold/volume-loud";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { ActivityCard, ActivityCardSkeleton } from "~/components/app/mcp-cards";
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
import { getMcpActivity } from "~/lib/mcp/functions";
import { getSettings, updateSettings } from "~/lib/settings/functions";
import { settingLimits } from "~/lib/settings/limits";
import type { SettingName } from "~/lib/settings/limits";

export const Route = createFileRoute("/(app)/_shell/settings/")({
  loader: async () => {
    const [settings, activity] = await Promise.all([getSettings(), getMcpActivity()]);
    return { settings, activity };
  },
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
  data,
}: {
  data?: {
    settings: Awaited<ReturnType<typeof getSettings>>;
    activity: Awaited<ReturnType<typeof getMcpActivity>>;
  };
}) {
  const settings = data?.settings;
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
          <TrayTitle>Run history</TrayTitle>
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
      <SoundsCard />
      {data ? <ActivityCard {...data.activity} /> : <ActivityCardSkeleton />}
    </PageBody>
  );
}

function Settings() {
  const data = Route.useLoaderData();

  return <SettingsPage data={data} />;
}

function SettingsPending() {
  return <SettingsPage />;
}
