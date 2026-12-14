import { useAsyncData, useRouter } from "@hamur/adapter-react";
import { DatabaseIcon, TrashIcon } from "@phosphor-icons/react";

import { ConfirmDialog } from "#app/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { TimeAgo } from "#app/components/app/time-ago";
import { Button } from "#app/components/ui/button";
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
import { deleteStorageEntry, listStorageEntries } from "#server";

type Project = { id: string; name: string; slug: string };

function Storage({
  project,
  entries,
}: {
  project: Project;
  entries: Awaited<ReturnType<typeof listStorageEntries>>;
}) {
  const router = useRouter();

  async function remove(key: string) {
    try {
      await deleteStorageEntry({ projectId: project.id, key });
      await router.refresh();
      notifySuccess(`Deleted ${key}`);
    } catch (error) {
      notifyError("Couldn’t delete the stored value", error);
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <DatabaseIcon weight="fill" />
        <TrayTitle>Storage</TrayTitle>
        <TrayDescription>Values the Storage node keeps between runs.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {entries.length === 0 && (
          <TrayRow className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
            Nothing stored yet. Add a Storage node to a workflow to keep a value such as a counter
            or the last id you processed.
          </TrayRow>
        )}
        {entries.map((entry) => (
          <TrayRow key={entry.key} className="flex-row items-center gap-3 py-3">
            <div className="flex min-w-0 grow flex-col">
              <span className="text-fg-primary truncate font-mono text-[12.5px]/5">
                {entry.key}
              </span>
              <span className="text-fg-tertiary truncate font-mono text-[12px]/[18px]">
                {entry.preview}
              </span>
            </div>
            <span className="text-fg-tertiary shrink-0 text-[12.5px]/[18px] max-sm:hidden">
              <TimeAgo timestamp={entry.updatedAt} />
            </span>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${entry.key}`}>
                  <TrashIcon />
                </Button>
              }
              title={`Delete ${entry.key}?`}
              description="Workflows that read this key get an empty value until something sets it again."
              confirmLabel="Delete value"
              cancelLabel="Keep value"
              onConfirm={() => remove(entry.key)}
            />
          </TrayRow>
        ))}
      </TrayPanel>
    </Tray>
  );
}

export default function ProjectStorage() {
  const project = useProject();
  const entries = useLoaded(useAsyncData(listStorageEntries, () => ({ projectId: project.id })));

  return (
    <PageBody>
      <Storage project={project} entries={entries} />
    </PageBody>
  );
}
