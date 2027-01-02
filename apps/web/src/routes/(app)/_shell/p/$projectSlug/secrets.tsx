import { KeyIcon as KeyBoldIcon } from "@solar-icons/react/bold/key";
import { AddIcon } from "@solar-icons/react/outline/add";
import { EyeIcon } from "@solar-icons/react/outline/eye";
import { EyeClosedIcon } from "@solar-icons/react/outline/eye-closed";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";
import type { ClipboardEvent, FormEvent } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import { CloseIcon } from "~/components/ui/close-icon";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { PasswordInput } from "~/components/ui/password-input";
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
import { streamed, useStreamed } from "~/lib/router/streamed";
import { parseDotenv } from "~/lib/secrets/dotenv";
import {
  deleteSecret,
  listSecrets,
  revealSecret,
  secretNamePattern,
  setSecrets,
  updateSecret,
} from "~/lib/secrets/functions";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/secrets")({
  loader: ({ params, parentMatchPromise }) =>
    streamed(async () => {
      const project =
        (await parentMatchPromise).loaderData ??
        (await getProject({ data: { slug: params.projectSlug } }));
      const secrets = await listSecrets({ data: { projectId: project.id } });
      return { secrets };
    }),
  component: ProjectSecrets,
  pendingComponent: ProjectSecretsPending,
});

type Project = { id: string; name: string; slug: string };

type Draft = { id: string; name: string; value: string };

let draftCount = 0;

function draftId() {
  draftCount += 1;
  return `draft-${draftCount}`;
}

function emptyDraft(): Draft {
  return { id: draftId(), name: "", value: "" };
}

type SavedSecret = Awaited<ReturnType<typeof listSecrets>>[number];

function SecretRow({
  secret,
  onRemove,
}: {
  secret: SavedSecret;
  onRemove: (secret: SavedSecret) => Promise<void>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  function toggleReveal() {
    if (revealed !== null) {
      setRevealed(null);
      return;
    }
    startTransition(async () => {
      try {
        const { value } = await revealSecret({ data: { secretId: secret.id } });
        setRevealed(value);
      } catch (error) {
        notifyError(`Couldn’t show ${secret.name}`, error);
      }
    });
  }

  function startEditing() {
    startTransition(async () => {
      try {
        const { value } = await revealSecret({ data: { secretId: secret.id } });
        setDraft(value);
        setEditing(true);
      } catch (error) {
        notifyError(`Couldn’t edit ${secret.name}`, error);
      }
    });
  }

  function cancelEditing() {
    setEditing(false);
    setDraft("");
  }

  function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) {
      notifyError("Every secret needs a value", new Error("Enter a value, or cancel."));
      return;
    }
    startTransition(async () => {
      try {
        await updateSecret({ data: { secretId: secret.id, value: draft } });
        setEditing(false);
        setDraft("");
        setRevealed(null);
        await router.invalidate();
        notifySuccess(`Updated ${secret.name}`);
      } catch (error) {
        notifyError("Couldn’t update the secret", error);
      }
    });
  }

  if (editing) {
    return (
      <TrayRow>
        <form onSubmit={saveEdit} className="flex flex-col gap-2" noValidate>
          <Label htmlFor={`secret-edit-${secret.id}`} className="font-mono">
            {secret.name}
          </Label>
          <PasswordInput
            id={`secret-edit-${secret.id}`}
            className="font-mono"
            autoComplete="off"
            maxLength={8192}
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={cancelEditing}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" disabled={pending}>
              Save changes
            </Button>
          </div>
        </form>
      </TrayRow>
    );
  }

  return (
    <TrayRow className="flex-row items-center gap-3 py-3">
      <div className="flex min-w-0 grow flex-col">
        <span className="text-fg-primary truncate font-mono text-[12.5px]/5">{secret.name}</span>
        {revealed !== null ? (
          <span className="text-fg-secondary font-mono text-[12.5px]/[18px] break-all select-all">
            {revealed}
          </span>
        ) : (
          <span className="text-fg-tertiary text-[12.5px]/[18px]">
            Updated <TimeAgo timestamp={secret.updatedAt} />
          </span>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={revealed !== null ? `Hide ${secret.name}` : `Show ${secret.name}`}
        disabled={pending}
        onClick={toggleReveal}
      >
        {revealed !== null ? <EyeClosedIcon /> : <EyeIcon />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Edit ${secret.name}`}
        disabled={pending}
        onClick={startEditing}
      >
        <PenIcon />
      </Button>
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
        onConfirm={() => onRemove(secret)}
      />
    </TrayRow>
  );
}

function Secrets({
  project,
  secrets,
}: {
  project?: Project;
  secrets?: Awaited<ReturnType<typeof listSecrets>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [drafts, setDrafts] = useState<Draft[]>(() => [emptyDraft()]);
  const [checked, setChecked] = useState(false);

  const filled = drafts.filter((draft) => draft.name.trim() || draft.value);
  const existing = new Set(secrets?.map((secret) => secret.name));
  const replacing = filled.filter((draft) => existing.has(draft.name.trim()));

  function update(id: string, patch: Partial<Draft>) {
    setDrafts((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)),
    );
  }

  function discard(id: string) {
    setDrafts((current) => {
      const rest = current.filter((draft) => draft.id !== id);
      return rest.length > 0 ? rest : [emptyDraft()];
    });
  }

  function paste(id: string, event: ClipboardEvent<HTMLInputElement>) {
    const entries = parseDotenv(event.clipboardData.getData("text"));
    if (entries.length === 0) return;
    event.preventDefault();
    const pasted = new Set(entries.map((entry) => entry.name));
    setDrafts((current) =>
      current.flatMap((draft) => {
        if (draft.id === id) return entries.map((entry) => ({ id: draftId(), ...entry }));
        return pasted.has(draft.name.trim()) ? [] : [draft];
      }),
    );
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setChecked(true);
    const entries = filled.map((draft) => ({ name: draft.name.trim(), value: draft.value }));
    if (entries.length === 0) {
      notifyError(
        "There’s nothing to save yet",
        new Error("Add a name and a value, or paste the contents of a .env file."),
      );
      return;
    }
    if (entries.some((entry) => !secretNamePattern.test(entry.name))) {
      notifyError(
        "A secret name won’t work",
        new Error(
          "Use capital letters, numbers and underscores, starting with a letter, like STRIPE_KEY.",
        ),
      );
      return;
    }
    if (entries.some((entry) => !entry.value)) {
      notifyError(
        "Every secret needs a value",
        new Error("Fill in the empty values, or remove those rows."),
      );
      return;
    }
    const repeated = entries.find(
      (entry, index) => entries.findIndex((other) => other.name === entry.name) !== index,
    );
    if (repeated) {
      notifyError(
        `${repeated.name} is listed twice`,
        new Error("Remove one of the rows, then save again."),
      );
      return;
    }
    const [first] = entries;
    const replacedCount = replacing.length;
    startTransition(async () => {
      try {
        await setSecrets({ data: { projectId: project.id, secrets: entries } });
        setDrafts([emptyDraft()]);
        setChecked(false);
        await router.invalidate();
        if (entries.length === 1 && first) {
          notifySuccess(
            replacedCount === 1 ? `Replaced ${first.name}` : `Saved ${first.name}`,
            `Use it in a node as {{ secrets.${first.name} }}.`,
          );
          return;
        }
        notifySuccess(
          `Saved ${entries.length} secrets`,
          replacedCount > 0
            ? `${replacedCount} of them replaced an existing value.`
            : "Use them in a node as {{ secrets.NAME }}.",
        );
      } catch (error) {
        notifyError("Couldn’t save the secrets", error);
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
          <SecretRow key={secret.id} secret={secret} onRemove={remove} />
        ))}
        <TrayRow>
          <form onSubmit={save} className="flex flex-col gap-2" noValidate>
            <div className="flex gap-2">
              <Label htmlFor={`secret-name-${drafts[0]?.id}`} className="min-w-0 flex-1">
                Name
              </Label>
              <Label htmlFor={`secret-value-${drafts[0]?.id}`} className="min-w-0 flex-1">
                Value
              </Label>
              <span className="size-7 shrink-0" />
            </div>
            {drafts.map((draft) => {
              const blank = !draft.name.trim() && !draft.value;
              const flagged = checked && !blank;
              return (
                <div key={draft.id} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      id={`secret-name-${draft.id}`}
                      aria-label="Name"
                      aria-invalid={
                        (flagged && !secretNamePattern.test(draft.name.trim())) || undefined
                      }
                      className="font-mono"
                      placeholder="STRIPE_KEY"
                      maxLength={64}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={draft.name}
                      onChange={(event) => update(draft.id, { name: event.target.value })}
                      onPaste={(event) => paste(draft.id, event)}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <PasswordInput
                      id={`secret-value-${draft.id}`}
                      aria-label="Value"
                      aria-invalid={(flagged && !draft.value) || undefined}
                      className="font-mono"
                      autoComplete="off"
                      maxLength={8192}
                      value={draft.value}
                      onChange={(event) => update(draft.id, { value: event.target.value })}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={draft.name ? `Remove ${draft.name}` : "Remove row"}
                    disabled={blank && drafts.length === 1}
                    onClick={() => discard(draft.id)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDrafts((current) => [...current, emptyDraft()])}
              >
                <AddIcon data-icon="inline-start" />
                Add another
              </Button>
              <Button type="submit" variant="secondary" disabled={pending || !project}>
                {filled.length > 1 ? `Save ${filled.length} secrets` : "Save secret"}
              </Button>
            </div>
          </form>
          <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
            {replacing.length > 0
              ? `${replacing.map((draft) => draft.name.trim()).join(", ")} already ${replacing.length === 1 ? "exists" : "exist"}. Saving replaces ${replacing.length === 1 ? "its value" : "their values"}.`
              : "Paste the contents of a .env file into a name field to add every variable at once."}
          </span>
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

function ProjectSecrets() {
  const { secrets } = useStreamed(Route.useLoaderData());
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
