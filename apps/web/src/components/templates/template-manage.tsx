import { useRouter } from "@tanstack/react-router";
import { useEffect, useState, useTransition } from "react";
import type { FormEvent } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { Link } from "~/components/app/link";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody, PageHeader } from "~/components/app/page";
import { PluginLogo } from "~/components/app/plugin-logo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Markdown } from "~/components/ui/markdown";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { invalidatePage } from "~/lib/router/invalidate";
import {
  deleteTemplate,
  exportTemplatePayload,
  regenerateTemplateToken,
  setTemplateListing,
  setTemplateShared,
  previewTemplateTextLeaks,
  updateTemplateDetails,
  updateTemplateVersion,
} from "~/lib/templates/functions";
import type { getMyTemplate } from "~/lib/templates/functions";
import type { TemplateLeak } from "~/lib/templates/leaks";

import {
  categoryLabelOf,
  isTemplateCategory,
  listingStatusOf,
  pluginOf,
  templateCategories,
} from "./template-meta";

type MyTemplate = Awaited<ReturnType<typeof getMyTemplate>>;

function downloadNameOf(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "template"}.chainos-template.json`;
}

export function TemplateManage({
  template,
  canUpdate,
}: {
  template: MyTemplate;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const [description, setDescription] = useState(template.description);
  const [shareUrl, setShareUrl] = useState(`/t/${template.token}`);
  const [pending, startTransition] = useTransition();
  const [needsAck, setNeedsAck] = useState(false);
  const [detailsAck, setDetailsAck] = useState(false);
  const [textLeaks, setTextLeaks] = useState<TemplateLeak[]>([]);

  useEffect(() => {
    setShareUrl(`${window.location.origin}/t/${template.token}`);
  }, [template.token]);

  useEffect(() => {
    setDescription(template.description);
  }, [template.description]);

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const plugins: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const item of template.requirements.plugins) {
      plugins[item.slot] = String(formData.get(`plugin:${item.slot}`) ?? "");
    }
    for (const name of template.requirements.secrets) {
      secrets[name] = String(formData.get(`secret:${name}`) ?? "");
    }
    const categoryValue = String(formData.get("category") ?? "");
    const details = {
      templateId: template.id,
      name: String(formData.get("name") ?? ""),
      summary: String(formData.get("summary") ?? ""),
      description,
      category: isTemplateCategory(categoryValue) ? categoryValue : null,
      creatorName: String(formData.get("creatorName") ?? ""),
      requirementNotes: { plugins, secrets },
    };
    startTransition(async () => {
      try {
        const leaks = await previewTemplateTextLeaks({ data: details });
        setTextLeaks(leaks);
        const blocking = leaks.filter((leak) => leak.kind === "secret-value");
        const warnings = leaks.filter((leak) => leak.kind === "token-pattern");
        if (blocking.length > 0) {
          notifyError(
            "Couldn’t save the template",
            new Error("Remove secret values from the public text before saving."),
          );
          return;
        }
        if (warnings.length > 0 && !detailsAck) {
          notifyError(
            "Couldn’t save the template",
            new Error("Confirm the credential warnings before saving."),
          );
          return;
        }
        await updateTemplateDetails({
          data: {
            ...details,
            acknowledgeWarnings: warnings.length > 0 ? true : undefined,
          },
        });
        setDetailsAck(false);
        setTextLeaks([]);
        await invalidatePage(router);
        notifySuccess(
          template.wantsListing && template.latestReviewStatus === "approved"
            ? "Saved details for review"
            : "Saved template details",
          template.wantsListing && template.latestReviewStatus === "approved"
            ? "The directory still shows the approved text."
            : undefined,
        );
      } catch (error) {
        notifyError("Couldn’t save the template", error);
      }
    });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      notifySuccess("Copied share link");
    } catch (error) {
      notifyError("Couldn’t copy the link", error);
    }
  }

  async function toggleShared(isShared: boolean) {
    try {
      await setTemplateShared({ data: { templateId: template.id, isShared } });
      await invalidatePage(router);
    } catch (error) {
      notifyError("Couldn’t update the share link", error);
    }
  }

  async function resetLink() {
    try {
      await regenerateTemplateToken({ data: { templateId: template.id } });
      await invalidatePage(router);
      notifySuccess("Share link reset", "The old link no longer works.");
    } catch (error) {
      notifyError("Couldn’t reset the link", error);
    }
  }

  async function publishUpdate(acknowledgeWarnings = false) {
    try {
      await updateTemplateVersion({
        data: { templateId: template.id, acknowledgeWarnings },
      });
      setNeedsAck(false);
      await invalidatePage(router);
      notifySuccess("Updated to the published version");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!acknowledgeWarnings && message.includes("confirm you want to continue")) {
        setNeedsAck(true);
        return;
      }
      notifyError("Couldn’t update the template", error);
    }
  }

  async function downloadFile() {
    try {
      const payload = await exportTemplatePayload({ data: { templateId: template.id } });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = downloadNameOf(template.name);
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError("Couldn’t download the template", error);
    }
  }

  async function toggleListing(wantsListing: boolean) {
    try {
      await setTemplateListing({ data: { templateId: template.id, wantsListing } });
      await invalidatePage(router);
    } catch (error) {
      notifyError("Couldn’t update the listing", error);
    }
  }

  async function remove() {
    try {
      await deleteTemplate({ data: { templateId: template.id } });
      notifySuccess("Deleted template", "Workflows people already imported are not affected.");
      await router.navigate({ to: "/templates", search: { tab: "mine" } });
    } catch (error) {
      notifyError("Couldn’t delete the template", error);
    }
  }

  return (
    <>
      <PageHeader
        title={template.name}
        parent={
          <Link to="/templates" search={{ tab: "browse" }}>
            Templates
          </Link>
        }
      >
        <Button variant="secondary" onClick={() => void downloadFile()}>
          Download file
        </Button>
      </PageHeader>
      <PageBody>
        {template.detailsAwaitingReview ? (
          <Tray>
            <TrayHeader>
              <TrayTitle>Details waiting for review</TrayTitle>
              <TrayDescription>
                A details edit is waiting for review. The directory still shows the approved text.
              </TrayDescription>
            </TrayHeader>
          </Tray>
        ) : null}

        {canUpdate ? (
          <Tray>
            <TrayHeader>
              <TrayTitle>Update available</TrayTitle>
              <TrayDescription>
                The published workflow has changed since this template was saved.
              </TrayDescription>
            </TrayHeader>
            <TrayPanel>
              <TrayRow className="flex-row items-center justify-between gap-3">
                <p className="text-fg-tertiary text-[13px]/5">
                  Update to the published version to share the latest graph.
                </p>
                <Button disabled={pending} onClick={() => void publishUpdate()}>
                  Update to the published version
                </Button>
              </TrayRow>
            </TrayPanel>
          </Tray>
        ) : null}

        <form onSubmit={saveDetails} className="flex flex-col gap-4">
          <Tray>
            <TrayHeader>
              <TrayTitle>Details</TrayTitle>
            </TrayHeader>
            <TrayPanel>
              <TrayRow className="gap-4">
                <Field>
                  <FieldLabel htmlFor="template-name">Name</FieldLabel>
                  <Input
                    id="template-name"
                    name="name"
                    defaultValue={template.name}
                    maxLength={80}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-summary">Summary</FieldLabel>
                  <Input
                    id="template-summary"
                    name="summary"
                    defaultValue={template.summary}
                    maxLength={160}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-category">Category</FieldLabel>
                  <NativeSelect
                    id="template-category"
                    name="category"
                    className="w-full"
                    defaultValue={template.category ?? ""}
                  >
                    <NativeSelectOption value="">No category</NativeSelectOption>
                    {templateCategories.map((category) => (
                      <NativeSelectOption key={category} value={category}>
                        {categoryLabelOf(category)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-creator">Creator name</FieldLabel>
                  <Input
                    id="template-creator"
                    name="creatorName"
                    defaultValue={template.creatorName}
                    maxLength={80}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-description">Description</FieldLabel>
                  <Textarea
                    id="template-description"
                    value={description}
                    maxLength={20_000}
                    className="min-h-40"
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </Field>
                <div className="border-edge-card bg-surface-card rounded-[10px] border-[0.5px] p-3.5">
                  <p className="text-fg-muted mb-2 text-[12px]/4 font-medium">Preview</p>
                  {description.trim() ? (
                    <Markdown>{description}</Markdown>
                  ) : (
                    <p className="text-fg-muted text-[13px]/5">Nothing to preview yet.</p>
                  )}
                </div>
              </TrayRow>
              {template.requirements.plugins.map((item) => (
                <TrayRow key={item.slot}>
                  <div className="flex items-start gap-3">
                    <PluginLogo plugin={pluginOf(item.plugin)} />
                    <Field className="grow">
                      <FieldLabel htmlFor={`plugin-${item.slot}`}>{item.label} note</FieldLabel>
                      <Input
                        id={`plugin-${item.slot}`}
                        name={`plugin:${item.slot}`}
                        defaultValue={template.requirementNotes.plugins[item.slot] ?? ""}
                        maxLength={160}
                      />
                    </Field>
                  </div>
                </TrayRow>
              ))}
              {template.requirements.secrets.map((name) => (
                <TrayRow key={name}>
                  <Field>
                    <FieldLabel htmlFor={`secret-${name}`}>{name} note</FieldLabel>
                    <Input
                      id={`secret-${name}`}
                      name={`secret:${name}`}
                      defaultValue={template.requirementNotes.secrets[name] ?? ""}
                      maxLength={160}
                    />
                  </Field>
                </TrayRow>
              ))}
              {textLeaks.length > 0 ? (
                <TrayRow className="gap-2">
                  <ul className="flex flex-col gap-1.5">
                    {textLeaks.map((leak, index) => (
                      <li
                        key={`${leak.nodeKey}:${leak.path}:${index}`}
                        className="text-fg-secondary"
                      >
                        <span className="text-fg-primary font-mono text-[12.5px]">
                          {leak.nodeKey}
                        </span>
                        {": "}
                        {leak.message}
                      </li>
                    ))}
                  </ul>
                  {textLeaks.some((leak) => leak.kind === "token-pattern") &&
                  !textLeaks.some((leak) => leak.kind === "secret-value") ? (
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="acknowledge-details-warnings"
                        checked={detailsAck}
                        onCheckedChange={(checked) => setDetailsAck(checked === true)}
                      />
                      <Label
                        htmlFor="acknowledge-details-warnings"
                        className="text-fg-secondary font-normal"
                      >
                        I understand these values will be copied into the template
                      </Label>
                    </div>
                  ) : null}
                </TrayRow>
              ) : null}
              <TrayRow className="flex-row justify-end">
                <Button type="submit" disabled={pending}>
                  Save details
                </Button>
              </TrayRow>
            </TrayPanel>
          </Tray>
        </form>

        <Tray>
          <TrayHeader>
            <TrayTitle>Share link</TrayTitle>
            <TrayDescription>
              Anyone with the link can view and import this template.
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            <TrayRow className="gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input readOnly value={shareUrl} className="min-w-0 grow" />
                <Button variant="secondary" onClick={() => void copyLink()}>
                  Copy
                </Button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-fg-primary text-[13px]/5 font-medium">
                    {template.isShared ? "Link is on" : "Link is off"}
                  </span>
                  <span className="text-fg-tertiary text-[12.5px]/[18px]">
                    {template.isShared
                      ? "Turn this off to disable the share page."
                      : "Turn this on to enable the share page."}
                  </span>
                </div>
                <Switch
                  checked={template.isShared}
                  onCheckedChange={(checked) => void toggleShared(checked === true)}
                />
              </div>
              <ConfirmDialog
                trigger={
                  <Button variant="secondary" className="w-fit">
                    Reset link
                  </Button>
                }
                title="Reset the share link?"
                description="The old link stops working. People who already imported the template keep their workflows."
                confirmLabel="Reset link"
                cancelLabel="Keep current link"
                onConfirm={resetLink}
              />
            </TrayRow>
          </TrayPanel>
        </Tray>

        <Tray>
          <TrayHeader>
            <TrayTitle>Marketplace</TrayTitle>
            <TrayDescription>
              {template.canListInDirectory
                ? "Each version is reviewed by the ChainOS team before it appears in Browse."
                : "Listing in the directory is done from ChainOS Cloud. Download the template file, import it into a Cloud account and submit it there."}
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {template.canListInDirectory ? (
              <TrayRow className="gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-fg-primary text-[13px]/5 font-medium">
                      List in Browse
                    </span>
                    <span className="text-fg-tertiary text-[12.5px]/[18px]">
                      Status: {listingStatusOf(template)}
                    </span>
                    {template.latestReviewStatus === "rejected" && template.latestReviewNote ? (
                      <span className="text-fg-secondary text-[12.5px]/[18px]">
                        Reviewer note: {template.latestReviewNote}
                      </span>
                    ) : null}
                  </div>
                  <Switch
                    checked={template.wantsListing}
                    onCheckedChange={(checked) => void toggleListing(checked === true)}
                  />
                </div>
                {template.wantsListing ? (
                  <Badge
                    variant={template.latestReviewStatus === "approved" ? "success" : "secondary"}
                  >
                    {listingStatusOf(template)}
                  </Badge>
                ) : null}
              </TrayRow>
            ) : (
              <TrayRow className="flex-row items-center justify-between gap-3">
                <p className="text-fg-tertiary text-[13px]/5">
                  Download the file to move this template to ChainOS Cloud.
                </p>
                <Button variant="secondary" onClick={() => void downloadFile()}>
                  Download file
                </Button>
              </TrayRow>
            )}
          </TrayPanel>
        </Tray>

        <Tray>
          <TrayHeader>
            <TrayTitle>Delete template</TrayTitle>
          </TrayHeader>
          <TrayPanel>
            <TrayRow className="flex-row items-center justify-between gap-3">
              <p className="text-fg-tertiary text-[13px]/5">
                Workflows people already imported are not affected.
              </p>
              <ConfirmDialog
                trigger={<Button variant="destructive">Delete template</Button>}
                title={`Delete ${template.name}?`}
                description="The share link and directory listing go away. Workflows people already imported are not affected."
                confirmLabel="Delete template"
                cancelLabel="Keep template"
                onConfirm={remove}
              />
            </TrayRow>
          </TrayPanel>
        </Tray>
      </PageBody>
      <AlertDialog open={needsAck} onOpenChange={setNeedsAck}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This version may contain a pasted credential</AlertDialogTitle>
            <AlertDialogDescription>
              Remove it, or confirm you want to continue and publish this version anyway.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void publishUpdate(true)}>Continue</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
