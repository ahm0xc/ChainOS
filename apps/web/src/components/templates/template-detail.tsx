import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { Link } from "~/components/app/link";
import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { PageBody, PageHeader } from "~/components/app/page";
import { PluginStack } from "~/components/app/plugin-stack";
import { UserAvatar } from "~/components/app/user-avatar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { Markdown } from "~/components/ui/markdown";
import { Skeleton } from "~/components/ui/skeleton";
import { avatarUrlOf } from "~/lib/account/avatar";
import { formatRelativeTime } from "~/lib/format";

import { rememberAfterLogin } from "./after-login";
import { ImportTemplateDialog } from "./import-template-dialog";
import { TemplateCanvas } from "./template-canvas";
import { categoryLabelOf, importCountLabel, pluginOf, uniquePlugins } from "./template-meta";
import type { PublicTemplate } from "./template-meta";
import { TemplateRequirements } from "./template-requirements";

const heroGrid = "grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-8";
const contentGrid = "grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <dt className="text-fg-muted text-[12px]/4 tracking-[-0.005em]">{label}</dt>
      <dd className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">{children}</dd>
    </div>
  );
}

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
  const pluginsNeeded = uniquePlugins(template.requirements);
  const Title = chrome === "public" ? "h1" : "h2";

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
    <div className="flex min-w-0 flex-col gap-8">
      <section className={heroGrid}>
        <div className="flex min-w-0 flex-col items-start gap-5 lg:py-3">
          {pluginsNeeded.length > 0 ? (
            <PluginStack
              plugins={pluginsNeeded.map((plugin) => pluginOf(plugin.plugin))}
              className="w-full"
            />
          ) : null}
          <div className="flex min-w-0 flex-col gap-2">
            <Title className="text-fg-primary text-[28px]/9 font-medium tracking-[-0.025em] text-balance">
              {template.name}
            </Title>
            <p className="text-fg-tertiary text-[14px]/[22px] tracking-[-0.005em] text-pretty">
              {template.summary}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="lg" onClick={startImport} disabled={needsNewerVersion}>
              Use this template
            </Button>
            {template.isReviewed ? <Badge variant="success">Verified</Badge> : null}
          </div>
          <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em] text-pretty lg:mt-auto">
            {needsNewerVersion
              ? `This template needs a newer version of ChainOS. Missing node types: ${missingNodeTypes.join(", ")}.`
              : "Imported workflows arrive as drafts that are off. Check the hosts and code before adding your keys."}
          </p>
        </div>
        <TemplateCanvas graph={template.graph} className="h-[300px] lg:h-full lg:min-h-[380px]" />
      </section>
      <section className={`border-edge border-t-[0.5px] pt-8 ${contentGrid}`}>
        <aside className="min-w-0">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 lg:sticky lg:top-5 lg:grid-cols-1">
            <Fact label="Created by">
              <span className="flex min-w-0 items-center gap-2">
                <UserAvatar
                  name={template.creatorName}
                  src={avatarUrlOf({ id: template.creatorId, image: template.creatorImage })}
                  size="sm"
                />
                <span className="truncate">{template.creatorName}</span>
              </span>
            </Fact>
            {template.updatedAt === null ? null : (
              <Fact label="Last update">{formatRelativeTime(template.updatedAt)}</Fact>
            )}
            {category ? (
              <Fact label="Category">
                <Badge variant="secondary">{category}</Badge>
              </Fact>
            ) : null}
            <Fact label="Version">{template.version}</Fact>
            <Fact label="Imports">{importCountLabel(template.importCount)}</Fact>
          </dl>
        </aside>
        <div className="flex min-w-0 flex-col gap-6">
          {template.description.trim() ? (
            <Markdown>{template.description}</Markdown>
          ) : (
            <p className="text-fg-muted text-[13px]/5">This template has no description yet.</p>
          )}
          <TemplateRequirements
            graph={template.graph}
            requirements={template.requirements}
            notes={template.requirementNotes}
          />
        </div>
      </section>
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
        <header className="border-edge mx-auto flex w-full max-w-[1120px] items-center border-b-[0.5px] px-5 py-4">
          <Link
            to="/"
            className="focus-visible:outline-ring flex items-center gap-2 rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <ChainosLogo className="text-brand-mark size-5" aria-hidden="true" />
            <span className="text-fg-primary text-[14px]/5 font-medium tracking-[-0.015em]">
              Chainos
            </span>
          </Link>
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
    <div className="flex flex-col gap-8">
      <div className={heroGrid}>
        <div className="flex flex-col gap-5 lg:py-3">
          <Skeleton className="size-7 rounded-[7px]" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-7 w-4/5" />
            <Skeleton className="h-3.5 w-full" />
          </div>
          <Skeleton className="h-9 w-36 rounded-[9px]" />
        </div>
        <Skeleton className="h-[300px] w-full rounded-[10px] lg:h-[380px]" />
      </div>
      <div className={`border-edge border-t-[0.5px] pt-8 ${contentGrid}`}>
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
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
