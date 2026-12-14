import { useAsyncData, useRouter } from "@hamur/adapter-react";
import { KeyIcon, TrashIcon } from "@phosphor-icons/react";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { ConfirmDialog } from "#app/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { TimeAgo } from "#app/components/app/time-ago";
import { Button } from "#app/components/ui/button";
import { Input } from "#app/components/ui/input";
import { Label } from "#app/components/ui/label";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { useProject } from "#app/hooks/use-project";
import { deleteSecret, listSecrets, setSecret } from "#server";
import { secretNamePattern } from "#shared/secrets/schemas.ts";

type Project = { id: string; name: string; slug: string };

function Secrets({
  project,
  secrets,
}: {
  project: Project;
  secrets: Awaited<ReturnType<typeof listSecrets>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const name = String(formData.get("name") ?? "").trim();
    const value = String(formData.get("value") ?? "");
    if (!secretNamePattern.test(name)) {
      notifyError(
        "That secret name won’t work",
        new Error(
          "Use capital letters, numbers and underscores, starting with a letter, like STRIPE_KEY.",
        ),
      );
      return;
    }
    if (!value) {
      notifyError("The secret needs a value", new Error("Paste the value, then save again."));
      return;
    }
    const replaced = secrets.some((secret) => secret.name === name);
    startTransition(async () => {
      try {
        await setSecret({ projectId: project.id, name, value });
        form.reset();
        await router.refresh();
        notifySuccess(
          replaced ? `Replaced ${name}` : `Saved ${name}`,
          `Use it in a node as {{ secrets.${name} }}.`,
        );
      } catch (error) {
        notifyError("Couldn’t save the secret", error);
      }
    });
  }

  async function remove(secret: { id: string; name: string }) {
    try {
      await deleteSecret({ secretId: secret.id });
      await router.refresh();
      notifySuccess(`Deleted ${secret.name}`);
    } catch (error) {
      notifyError("Couldn’t delete the secret", error);
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <KeyIcon weight="fill" />
        <TrayTitle>Secrets</TrayTitle>
        <TrayDescription>
          Encrypted API keys and tokens for this project’s workflows.
        </TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {secrets.map((secret) => (
          <TrayRow key={secret.id} className="flex-row items-center gap-3 py-3">
            <div className="flex min-w-0 grow flex-col">
              <span className="text-fg-primary truncate font-mono text-[12.5px]/5">
                {secret.name}
              </span>
              <span className="text-fg-tertiary text-[12.5px]/[18px]">
                Updated <TimeAgo timestamp={secret.updatedAt} />
              </span>
            </div>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${secret.name}`}>
                  <TrashIcon />
                </Button>
              }
              title={`Delete ${secret.name}?`}
              description="Workflows that read this secret will fail at that step until you add it again. You can’t get the value back."
              confirmLabel="Delete secret"
              cancelLabel="Keep secret"
              onConfirm={() => remove(secret)}
            />
          </TrayRow>
        ))}
        <TrayRow>
          <form onSubmit={save} className="flex flex-col gap-2 sm:flex-row sm:items-end" noValidate>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Label htmlFor="secret-name">Name</Label>
              <Input
                id="secret-name"
                name="name"
                className="font-mono"
                placeholder="STRIPE_KEY"
                maxLength={64}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Label htmlFor="secret-value">Value</Label>
              <Input
                id="secret-value"
                name="value"
                type="password"
                autoComplete="off"
                maxLength={8192}
              />
            </div>
            <Button type="submit" variant="secondary" disabled={pending}>
              Save secret
            </Button>
          </form>
          <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
            Values are never shown again after saving. Saving a name that already exists replaces
            its value.
          </span>
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

export default function ProjectSecrets() {
  const project = useProject();
  const secrets = useLoaded(useAsyncData(listSecrets, () => ({ projectId: project.id })));

  return (
    <PageBody>
      <Secrets project={project} secrets={secrets} />
    </PageBody>
  );
}
