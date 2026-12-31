import { useRef, useState } from "react";

import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { notifyError } from "~/components/app/notify";
import { Button } from "~/components/ui/button";
import { prepareImportedTemplate } from "~/lib/templates/sanitize";
import { portablePayloadSchema } from "~/lib/templates/schemas";
import type { PortablePayload } from "~/lib/templates/schemas";

import { ImportTemplateDialog } from "./import-template-dialog";

const unreadableMessage = "This is not a ChainOS workflow or template file.";

export function ImportFileButton({ projects }: { projects: ProjectChoice[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<PortablePayload | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = portablePayloadSchema.safeParse(JSON.parse(await file.text()));
      if (parsed.success) {
        const prepared = prepareImportedTemplate(parsed.data.graph);
        setPayload({
          ...parsed.data,
          graph: prepared.graph,
          requirements: prepared.requirements,
        });
      } else {
        notifyError("Couldn’t read that file", new Error(unreadableMessage));
      }
    } catch {
      notifyError("Couldn’t read that file", new Error(unreadableMessage));
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        aria-label="Workflow or template file"
        accept="application/json,.json"
        className="sr-only"
        onChange={(event) => void onFile(event.target.files?.[0])}
      />
      <Button variant="secondary" onClick={() => inputRef.current?.click()}>
        Import from file
      </Button>
      {payload ? (
        <ImportTemplateDialog
          open
          onOpenChange={(open) => {
            if (!open) setPayload(null);
          }}
          projects={projects}
          defaultName={payload.name}
          source={{ kind: "payload", payload }}
        />
      ) : null}
    </>
  );
}
