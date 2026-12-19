import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { PageBody, PageHeader } from "~/components/app/page";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { Markdown } from "~/components/ui/markdown";
import { Skeleton } from "~/components/ui/skeleton";

import { rememberAfterLogin } from "./after-login";
import { ImportTemplateDialog } from "./import-template-dialog";
import { TemplateCanvas } from "./template-canvas";
import { categoryLabelOf, importCountLabel } from "./template-meta";
import type { PublicTemplate } from "./template-meta";
import { TemplateRequirements } from "./template-requirements";

export function TemplateDetail({
  template,
  source,
  signedIn,
  projects,
  chrome,
  parent,
}: {
  template: PublicTemplate;
  source: "link" | "directory";
  signedIn: boolean;
  projects: ProjectChoice[];
  chrome: "public" | "app";
  parent?: ReactNode;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const category = categoryLabelOf(template.category);
  const missingNodeTypes = template.missingNodeTypes ?? [];
  const needsNewerVersion = missingNodeTypes.length > 0;

  function startImport() {
    if (needsNewerVersion) return;
    if (!signedIn) {
      rememberAfterLogin(`/t/${template.token}`);
      void navigate({ to: "/login" });
      return;
    }
    setOpen(true);
  }

  const body = (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          {chrome === "public" ? (
            <h1 className="text-fg-primary text-[20px]/6 font-medium tracking-[-0.015em]">
              {template.name}
            </h1>
          ) : null}
          <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">{template.summary}</p>
          <p className="text-fg-muted text-[12.5px]/[18px]">
            by {template.creatorName}
            {category ? ` · ${category}` : ""}
            {` · Version ${template.version}`}
            {` · ${importCountLabel(template.importCount)}`}
          </p>
          {template.isReviewed ? <Badge variant="success">Reviewed</Badge> : null}
        </div>
        <Button onClick={startImport} disabled={needsNewerVersion}>
          Import
        </Button>
      </div>
      {needsNewerVersion ? (
        <p className="text-fg-secondary text-[13px]/5 tracking-[-0.005em]">
          This template needs a newer version of ChainOS. Missing node types:{" "}
          {missingNodeTypes.join(", ")}.
        </p>
      ) : (
        <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
          Imported workflows arrive as drafts that are off. Check the hosts and code before adding
          your keys.
        </p>
      )}
      <TemplateCanvas graph={template.graph} />
      {template.description.trim() ? (
        <Markdown>{template.description}</Markdown>
      ) : (
        <p className="text-fg-muted text-[13px]/5">This template has no description yet.</p>
      )}
      <TemplateRequirements
        requirements={template.requirements}
        notes={template.requirementNotes}
      />
      {signedIn ? (
        <ImportTemplateDialog
          open={open}
          onOpenChange={setOpen}
          projects={projects}
          defaultName={template.name}
          source={{ kind: "token", token: template.token, source }}
        />
      ) : null}
    </div>
  );

  if (chrome === "public") {
    return (
      <div className="bg-surface-main text-fg-secondary min-h-svh">
        <header className="border-edge mx-auto flex w-full max-w-[1120px] items-center gap-2 border-b-[0.5px] px-5 py-4">
          <ChainosLogo className="text-brand-mark size-5" aria-hidden="true" />
          <span className="text-fg-primary text-[14px]/5 font-medium tracking-[-0.015em]">
            Chainos
          </span>
        </header>
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-4 p-5">{body}</div>
      </div>
    );
  }

  return (
    <>
      <PageHeader title={template.name} parent={parent} />
      <PageBody>{body}</PageBody>
    </>
  );
}

export function TemplateDetailPending({ chrome }: { chrome: "public" | "app" }) {
  const skeleton = (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-3 w-80 max-w-full" />
      <Skeleton className="h-[360px] w-full rounded-[10px]" />
      <Skeleton className="h-24 w-full" />
    </div>
  );

  if (chrome === "public") {
    return (
      <div className="bg-surface-main min-h-svh p-5">
        <div className="mx-auto w-full max-w-[1120px]">{skeleton}</div>
      </div>
    );
  }

  return (
    <>
      <PageHeader title={undefined} />
      <PageBody>{skeleton}</PageBody>
    </>
  );
}
