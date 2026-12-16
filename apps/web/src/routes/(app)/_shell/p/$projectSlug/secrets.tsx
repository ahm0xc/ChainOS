import { KeyIcon as KeyBoldIcon } from "@solar-icons/react/bold/key";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { getProject } from "~/lib/projects/functions";
import { deleteSecret, listSecrets, secretNamePattern, setSecret } from "~/lib/secrets/functions";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/secrets")({
  loader: async ({ params, parentMatchPromise }) => {
    const project =
      (await parentMatchPromise).loaderData ??
      (await getProject({ data: { slug: params.projectSlug } }));
    const secrets = await listSecrets({ data: { projectId: project.id } });
    return { secrets };
  },
  component: ProjectSecrets,
  pendingComponent: ProjectSecretsPending,
});

type Project = { id: string; name: string; slug: string };

function Secrets({
  project,
  secrets,
}: {
  project?: Project;
  secrets?: Awaited<ReturnType<typeof listSecrets>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !secrets) return;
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
        await setSecret({ data: { projectId: project.id, name, value } });
        form.reset();
        await router.invalidate();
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
      await deleteSecret({ data: { secretId: secret.id } });
      await router.invalidate();
      notifySuccess(`Deleted ${secret.name}`);
    } catch (error) {
      notifyError("Couldn’t delete the secret", error);
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <KeyBoldIcon />
        <TrayTitle>Secrets</TrayTitle>
        <TrayDescription>
          Encrypted API keys and tokens for this project’s workflows.
        </TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {!secrets &&
          ["w-28", "w-36", "w-24"].map((width) => (
            <TrayRow key={width} className="flex-row items-center gap-3 py-3">
              <div className="flex min-w-0 grow flex-col">
                <Skeleton className={`my-1 h-3 ${width}`} />
                <Skeleton className="my-[3px] h-3 w-32" />
              </div>
              <Skeleton className="size-7" />
            </TrayRow>
          ))}
        {secrets?.map((secret) => (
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
                  <TrashBinTrashIcon />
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
            <Button type="submit" variant="secondary" disabled={pending || !project}>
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

function ProjectSecrets() {
  const { secrets } = Route.useLoaderData();
  const project = projectRoute.useLoaderData();

  return (
    <PageBody>
      <Secrets project={project} secrets={secrets} />
    </PageBody>
  );
}

function ProjectSecretsPending() {
  return (
    <PageBody>
      <Secrets />
    </PageBody>
  );
}
