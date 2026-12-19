import { useRef, useState } from "react";

import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { notifyError } from "~/components/app/notify";
import { Button } from "~/components/ui/button";
import { prepareImportedTemplate } from "~/lib/templates/sanitize";
import { templatePayloadSchema } from "~/lib/templates/schemas";
import type { TemplatePayload } from "~/lib/templates/schemas";

import { ImportTemplateDialog } from "./import-template-dialog";

export function ImportFileButton({ projects }: { projects: ProjectChoice[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<TemplatePayload | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = templatePayloadSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        notifyError("Couldn’t read that file", new Error("This is not a ChainOS template file."));
        return;
      }
      const prepared = prepareImportedTemplate(parsed.data.graph);
      setPayload({
        ...parsed.data,
        graph: prepared.graph,
        requirements: prepared.requirements,
      });
    } catch {
      notifyError("Couldn’t read that file", new Error("This is not a ChainOS template file."));
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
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
          defaultName={typeof payload.name === "string" ? payload.name : ""}
          source={{ kind: "payload", payload }}
        />
      ) : null}
    </>
  );
}
