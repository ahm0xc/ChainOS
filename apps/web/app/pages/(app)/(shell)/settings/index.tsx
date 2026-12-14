import { useAsyncData, useRouter } from "@hamur/adapter-react";
import { GearSixIcon } from "@phosphor-icons/react";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { ActivityCard } from "#app/components/app/mcp-cards";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { Button } from "#app/components/ui/button";
import { Input } from "#app/components/ui/input";
import { Label } from "#app/components/ui/label";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { getMcpActivity, getSettings, updateSettings } from "#server";
import { settingLimits } from "#shared/settings/limits.ts";
import type { SettingName } from "#shared/settings/limits.ts";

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

export default function Settings() {
  const settings = useLoaded(useAsyncData(getSettings));
  const activity = useLoaded(useAsyncData(getMcpActivity));
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
        await updateSettings(next);
        await router.refresh();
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
          <GearSixIcon weight="fill" />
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
                    <span className="text-fg-tertiary w-8 text-[13px]/5">{field.unit}</span>
                  </div>
                </TrayRow>
              );
            })}
            <TrayFooter>
              <Button type="submit" disabled={pending}>
                Save
              </Button>
            </TrayFooter>
          </form>
        </TrayPanel>
      </Tray>
      <ActivityCard {...activity} />
    </PageBody>
  );
}
