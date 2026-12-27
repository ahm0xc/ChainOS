import { plugins } from "@repo/engine/registry";
import { CopyIcon } from "@solar-icons/react/outline/copy";
import { ShareIcon } from "@solar-icons/react/outline/share";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Link } from "~/components/app/link";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PluginLogo } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { OptionSelect } from "~/components/ui/option-select";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { getAppSession } from "~/lib/auth/functions";
import { discardPreloads } from "~/lib/router/preload";
import { categoryLabels, isTemplateCategory, templateCategories } from "~/lib/templates/categories";
import {
  createTemplate,
  previewTemplateTextLeaks,
  setTemplateShared,
  updateTemplateVersion,
} from "~/lib/templates/functions";
import type { templateStateOf } from "~/lib/templates/functions";
import type { TemplateLeak } from "~/lib/templates/leaks";
import type { TemplateRequirements } from "~/lib/templates/sanitize";

export type TemplateState = Awaited<ReturnType<typeof templateStateOf>>;

const publishFirstReason =
  "Publish this workflow first. Templates are made from the published version.";

const categoryOptions = [
  { value: "", label: "No category" },
  ...templateCategories.map((value) => ({ value, label: categoryLabels[value] })),
];

type CreateStep = "confirm" | "details" | "manual" | "requirements" | "leaks" | "done";

function shareUrlOf(token: string) {
  return `${window.location.origin}/t/${token}`;
}

function copyText(text: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => notifySuccess("Copied", text))
    .catch(() =>
      notifyError("Couldn’t copy", new Error("Your browser blocked access to the clipboard.")),
    );
}

function pluginOf(id: string) {
  return plugins.find((item) => item.id === id) ?? null;
}

function reviewLabel(status: string) {
  if (status === "pending") return "Listing in review";
  if (status === "approved") return "Listed";
  if (status === "rejected") return "Listing rejected";
  return null;
}

function statusLineOf(template: NonNullable<TemplateState["template"]>) {
  const parts = [template.isShared ? "Link on" : "Link off"];
  const review = template.wantsListing ? reviewLabel(template.latestReviewStatus) : null;
  if (review) parts.push(review);
  parts.push(template.importCount === 1 ? "1 import" : `${template.importCount} imports`);
  return parts.join(" · ");
}

function leaksOf(leaks: TemplateLeak[], kind: TemplateLeak["kind"]) {
  return leaks.filter((leak) => leak.kind === kind);
}

function CopyLinkRow({ url }: { url: string }) {
  return (
    <div className="flex gap-2">
      <Input readOnly value={url} aria-label="Share link" className="font-mono" />
      <Button variant="secondary" size="icon" aria-label="Copy link" onClick={() => copyText(url)}>
        <CopyIcon />
      </Button>
    </div>
  );
}

function LeakList({ leaks }: { leaks: TemplateLeak[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {leaks.map((leak, index) => (
        <li key={`${leak.nodeId}:${leak.path}:${index}`} className="text-fg-secondary">
          <span className="text-fg-primary font-mono text-[12.5px]">{leak.nodeKey}</span>
          {": "}
          {leak.message}
        </li>
      ))}
    </ul>
  );
}

function RequirementsStep({
  requirements,
  pluginNotes,
  secretNotes,
  onPluginNote,
  onSecretNote,
}: {
  requirements: TemplateRequirements;
  pluginNotes: Record<string, string>;
  secretNotes: Record<string, string>;
  onPluginNote: (slot: string, note: string) => void;
  onSecretNote: (name: string, note: string) => void;
}) {
  return (
    <div className="flex max-h-[min(60vh,28rem)] flex-col gap-4 overflow-y-auto pr-1">
      {requirements.plugins.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-fg-primary font-medium">Plugins</p>
          <p className="text-fg-tertiary text-[12.5px]/[18px]">
            Detected from this workflow. Anyone who imports it will connect their own.
          </p>
          {requirements.plugins.map((item) => (
            <div
              key={item.slot}
              className="border-edge-row flex flex-col gap-2 rounded-[10px] border-[0.5px] p-2.5"
            >
              <div className="flex items-center gap-2.5">
                <PluginLogo plugin={pluginOf(item.plugin)} className="size-8 rounded-[8px]" />
                <div className="min-w-0">
                  <p className="text-fg-primary truncate font-medium">{item.label}</p>
                  <p className="text-fg-muted truncate text-[12.5px]/[18px]">{item.plugin}</p>
                </div>
              </div>
              <Input
                aria-label={`Where to get ${item.label}`}
                placeholder="Where to get this"
                maxLength={160}
                value={pluginNotes[item.slot] ?? ""}
                onChange={(event) => onPluginNote(item.slot, event.target.value)}
              />
            </div>
          ))}
        </div>
      ) : null}
      {requirements.secrets.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-fg-primary font-medium">Secrets</p>
          {requirements.secrets.map((name) => (
            <div
              key={name}
              className="border-edge-row flex flex-col gap-2 rounded-[10px] border-[0.5px] p-2.5"
            >
              <p className="text-fg-primary font-mono text-[12.5px]">{name}</p>
              <Input
                aria-label={`Where to get ${name}`}
                placeholder="Where to get this"
                maxLength={160}
                value={secretNotes[name] ?? ""}
                onChange={(event) => onSecretNote(name, event.target.value)}
              />
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <p className="text-fg-primary font-medium">Also in this workflow</p>
        <p className="text-fg-tertiary text-[12.5px]/[18px]">
          {requirements.hosts.length > 0
            ? `Calls ${requirements.hosts.join(", ")}.`
            : "Does not call outside hosts."}
        </p>
        <p className="text-fg-tertiary text-[12.5px]/[18px]">
          {requirements.codeNodeCount === 1
            ? "1 code node."
            : `${requirements.codeNodeCount} code nodes.`}
        </p>
      </div>
    </div>
  );
}

function LeakStep({
  leaks,
  acknowledged,
  onAcknowledged,
}: {
  leaks: TemplateLeak[];
  acknowledged: boolean;
  onAcknowledged: (value: boolean) => void;
}) {
  const blocking = leaksOf(leaks, "secret-value");
  const warnings = leaksOf(leaks, "token-pattern");

  if (blocking.length > 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-fg-secondary">
          A secret value is still in the workflow or the public text. Remove it before saving this
          template.
        </p>
        <LeakList leaks={blocking} />
      </div>
    );
  }

  if (warnings.length === 0) {
    return <p className="text-fg-secondary">No pasted credentials were found.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-fg-secondary">
        These values may contain a pasted credential or a trigger URL. Remove them, or confirm you
        want to continue.
      </p>
      <LeakList leaks={warnings} />
      <div className="flex items-start gap-2">
        <Checkbox
          id="acknowledge-template-warnings"
          checked={acknowledged}
          onCheckedChange={(checked) => onAcknowledged(checked === true)}
        />
        <Label htmlFor="acknowledge-template-warnings" className="text-fg-secondary font-normal">
          I understand these values will be copied into the template
        </Label>
      </div>
    </div>
  );
}

export function ShareTemplateButton({
  workflowId,
  workflowName,
  state: loaded,
  hasUnpublishedChanges,
  onRefresh,
}: {
  workflowId: string;
  workflowName: string;
  state: TemplateState | null;
  hasUnpublishedChanges: boolean;
  onRefresh: () => Promise<TemplateState | null>;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [step, setStep] = useState<CreateStep>("confirm");
  const [name, setName] = useState(workflowName);
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [description, setDescription] = useState("");
  const [pluginNotes, setPluginNotes] = useState<Record<string, string>>({});
  const [secretNotes, setSecretNotes] = useState<Record<string, string>>({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, setPending] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [updateAcknowledged, setUpdateAcknowledged] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [textLeaks, setTextLeaks] = useState<TemplateLeak[]>([]);
  const opened = useRef(false);
  const router = useRouter();
  const wasUnpublished = useRef(hasUnpublishedChanges);
  const refresh = useRef(onRefresh);

  const state =
    loaded && hasUnpublishedChanges
      ? { ...loaded, canCreate: false, canUpdate: false, blockedReason: publishFirstReason }
      : loaded;
  const template = state?.template ?? null;
  const preview = state?.preview ?? null;
  const leaks = [...(preview?.leaks ?? []), ...textLeaks];
  const blockingLeaks = leaksOf(leaks, "secret-value");
  const warningLeaks = leaksOf(leaks, "token-pattern");
  const canContinueLeaks =
    blockingLeaks.length === 0 && (warningLeaks.length === 0 || acknowledged);
  const graphWarningLeaks = leaksOf(preview?.leaks ?? [], "token-pattern");
  const graphBlockingLeaks = leaksOf(preview?.leaks ?? [], "secret-value");

  useEffect(() => {
    if (!createOpen || opened.current) return;
    opened.current = true;
    setStep("confirm");
    setName(workflowName);
    setSummary("");
    setCategory("");
    setDescription("");
    setPluginNotes({});
    setSecretNotes({});
    setAcknowledged(false);
    setTextLeaks([]);
    setCreatedUrl(null);
    getAppSession()
      .then((session) => {
        if (session?.user.name) setCreatorName(session.user.name);
      })
      .catch(() => {});
  }, [createOpen, workflowName]);

  useEffect(() => {
    if (!createOpen) opened.current = false;
  }, [createOpen]);

  useEffect(() => {
    refresh.current = onRefresh;
  });

  useEffect(() => {
    const becameClean = wasUnpublished.current && !hasUnpublishedChanges;
    wasUnpublished.current = hasUnpublishedChanges;
    if (becameClean && (popoverOpen || createOpen)) void refresh.current();
  }, [hasUnpublishedChanges, popoverOpen, createOpen]);

  async function openShare() {
    const next = await onRefresh();
    if (!next) return;
    if (next.template) setPopoverOpen(true);
    else setCreateOpen(true);
  }

  async function submitCreate() {
    if (!state?.canCreate) return;
    setPending(true);
    try {
      const created = await createTemplate({
        data: {
          workflowId,
          name: name.trim() || workflowName,
          summary: summary.trim(),
          description,
          category: isTemplateCategory(category) ? category : null,
          creatorName: creatorName.trim() || undefined,
          requirementNotes: { plugins: pluginNotes, secrets: secretNotes },
          acknowledgeWarnings: warningLeaks.length > 0 ? acknowledged : undefined,
        },
      });
      discardPreloads(router);
      setCreatedUrl(shareUrlOf(created.token));
      setStep("done");
      await onRefresh();
    } catch (error) {
      notifyError("Couldn’t create the template", error);
    }
    setPending(false);
  }

  async function changeShared(isShared: boolean) {
    if (!template) return;
    setSharing(true);
    try {
      await setTemplateShared({ data: { templateId: template.id, isShared } });
      discardPreloads(router);
      await onRefresh();
    } catch (error) {
      notifyError(isShared ? "Couldn’t turn the link on" : "Couldn’t turn the link off", error);
    }
    setSharing(false);
  }

  async function updateTemplate() {
    if (!template) return;
    if (graphBlockingLeaks.length > 0) {
      notifyError(
        "Couldn’t update the template",
        new Error("Move secret values into secrets, then publish again."),
      );
      return;
    }
    if (graphWarningLeaks.length > 0 && !updateAcknowledged) {
      notifyError(
        "Couldn’t update the template",
        new Error("Confirm the credential warnings before updating."),
      );
      return;
    }
    setUpdating(true);
    try {
      const result = await updateTemplateVersion({
        data: {
          templateId: template.id,
          acknowledgeWarnings: graphWarningLeaks.length > 0 ? true : undefined,
        },
      });
      discardPreloads(router);
      notifySuccess(`Updated the template to version ${result.version}`);
      setUpdateAcknowledged(false);
      await onRefresh();
    } catch (error) {
      notifyError("Couldn’t update the template", error);
    }
    setUpdating(false);
  }

  function nextFromDetails() {
    if (!summary.trim()) {
      notifyError(
        "Add a summary",
        new Error("The summary is a short plain-text line, up to 160 characters."),
      );
      return;
    }
    setStep("manual");
  }

  async function openLeaks() {
    try {
      const found = await previewTemplateTextLeaks({
        data: {
          workflowId,
          name: name.trim() || workflowName,
          summary: summary.trim(),
          description,
          creatorName: creatorName.trim() || undefined,
          requirementNotes: { plugins: pluginNotes, secrets: secretNotes },
        },
      });
      setTextLeaks(found);
      setAcknowledged(false);
      setStep("leaks");
    } catch (error) {
      notifyError("Couldn’t check the template text", error);
    }
  }

  const shareButton = (
    <Button
      variant="secondary"
      onClick={() => {
        if (!template) void openShare();
      }}
    >
      <ShareIcon data-icon="inline-start" />
      Share
    </Button>
  );

  return (
    <>
      {template ? (
        <Popover
          open={popoverOpen}
          onOpenChange={(open) => {
            setPopoverOpen(open);
            if (open) void onRefresh();
          }}
        >
          <PopoverTrigger render={shareButton} />
          <PopoverContent align="end" className="w-80">
            <PopoverHeader>
              <PopoverTitle>Share template</PopoverTitle>
              <PopoverDescription>
                Version {template.latestVersion}. {statusLineOf(template)}
              </PopoverDescription>
            </PopoverHeader>
            <CopyLinkRow url={shareUrlOf(template.token)} />
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="template-link-shared" className="text-fg-secondary font-normal">
                Link on
              </Label>
              <Switch
                id="template-link-shared"
                checked={template.isShared}
                disabled={sharing}
                onCheckedChange={(checked) => void changeShared(checked === true)}
              />
            </div>
            {template.detailsAwaitingReview ? (
              <p className="text-fg-tertiary text-[12.5px]/[18px]">
                A details edit is waiting for review. The directory still shows the approved text.
              </p>
            ) : null}
            {!state?.canUpdate &&
            state?.blockedReason?.startsWith("Publish this workflow first") ? (
              <p className="text-fg-tertiary text-[12.5px]/[18px]">{state.blockedReason}</p>
            ) : null}
            {state?.canUpdate ? (
              <div className="border-edge-row flex flex-col gap-2 rounded-[10px] border-[0.5px] p-2.5">
                <p className="text-fg-primary">The template is behind the published version</p>
                {graphBlockingLeaks.length > 0 ? (
                  <>
                    <p className="text-fg-tertiary text-[12.5px]/[18px]">
                      Move secret values into secrets before updating.
                    </p>
                    <LeakList leaks={graphBlockingLeaks} />
                  </>
                ) : null}
                {graphBlockingLeaks.length === 0 && graphWarningLeaks.length > 0 ? (
                  <>
                    <LeakList leaks={graphWarningLeaks} />
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="acknowledge-update-warnings"
                        checked={updateAcknowledged}
                        onCheckedChange={(checked) => setUpdateAcknowledged(checked === true)}
                      />
                      <Label
                        htmlFor="acknowledge-update-warnings"
                        className="text-fg-secondary font-normal"
                      >
                        I understand these values will be copied into the template
                      </Label>
                    </div>
                  </>
                ) : null}
                <Button
                  variant="secondary"
                  disabled={
                    updating ||
                    graphBlockingLeaks.length > 0 ||
                    (graphWarningLeaks.length > 0 && !updateAcknowledged)
                  }
                  onClick={() => void updateTemplate()}
                >
                  {updating ? <Spinner className="text-current" /> : null}
                  Update template
                </Button>
              </div>
            ) : null}
            <Link
              to="/templates/$templateId"
              params={{ templateId: template.id }}
              className="text-brand-strong hover:text-fg-primary text-[13px]/5 underline-offset-4 hover:underline"
            >
              Manage template
            </Link>
          </PopoverContent>
        </Popover>
      ) : (
        shareButton
      )}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          {step === "confirm" ? (
            <>
              <DialogHeader>
                <DialogTitle>Share this workflow</DialogTitle>
                <DialogDescription>
                  This creates a template, a separate shareable copy. The workflow itself is
                  unchanged. Anyone with the link can view the copy. Credentials and secret values
                  are never included.
                </DialogDescription>
              </DialogHeader>
              {state && !state.canCreate ? (
                <p className="text-fg-secondary">{state.blockedReason}</p>
              ) : null}
              <DialogFooter>
                <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
                {state?.canCreate ? (
                  <Button onClick={() => setStep("details")}>Continue</Button>
                ) : null}
              </DialogFooter>
            </>
          ) : null}
          {step === "details" ? (
            <>
              <DialogHeader>
                <DialogTitle>Template details</DialogTitle>
                <DialogDescription>
                  These appear on the share page. The workflow name stays as it is.
                </DialogDescription>
              </DialogHeader>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="template-name">Name</FieldLabel>
                  <Input
                    id="template-name"
                    value={name}
                    maxLength={80}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-summary">Summary</FieldLabel>
                  <Input
                    id="template-summary"
                    value={summary}
                    maxLength={160}
                    onChange={(event) => setSummary(event.target.value)}
                  />
                  <FieldDescription>{summary.length}/160 · Plain text</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-category">Category</FieldLabel>
                  <OptionSelect
                    id="template-category"
                    value={category}
                    options={categoryOptions}
                    placeholder="Optional"
                    onChange={setCategory}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="template-creator">Creator name</FieldLabel>
                  <Input
                    id="template-creator"
                    value={creatorName}
                    maxLength={80}
                    onChange={(event) => setCreatorName(event.target.value)}
                  />
                </Field>
              </FieldGroup>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setStep("confirm")}>
                  Back
                </Button>
                <Button onClick={nextFromDetails}>Continue</Button>
              </DialogFooter>
            </>
          ) : null}
          {step === "manual" ? (
            <>
              <DialogHeader>
                <DialogTitle>Description and manual</DialogTitle>
                <DialogDescription>
                  Explain what this workflow does and how to use it. Markdown is supported.
                </DialogDescription>
              </DialogHeader>
              <Textarea
                aria-label="Description and manual"
                value={description}
                rows={10}
                maxLength={20_000}
                className="min-h-48"
                onChange={(event) => setDescription(event.target.value)}
              />
              <DialogFooter>
                <Button variant="secondary" onClick={() => setStep("details")}>
                  Back
                </Button>
                <Button onClick={() => setStep("requirements")}>Continue</Button>
              </DialogFooter>
            </>
          ) : null}
          {step === "requirements" ? (
            <>
              <DialogHeader>
                <DialogTitle>Requirements</DialogTitle>
                <DialogDescription>
                  Plugins and secrets this copy needs. Notes are optional.
                </DialogDescription>
              </DialogHeader>
              {preview ? (
                <RequirementsStep
                  requirements={preview.requirements}
                  pluginNotes={pluginNotes}
                  secretNotes={secretNotes}
                  onPluginNote={(slot, note) =>
                    setPluginNotes((current) => ({ ...current, [slot]: note }))
                  }
                  onSecretNote={(secret, note) =>
                    setSecretNotes((current) => ({ ...current, [secret]: note }))
                  }
                />
              ) : (
                <p className="text-fg-secondary">Publish this workflow to see its requirements.</p>
              )}
              <DialogFooter>
                <Button variant="secondary" onClick={() => setStep("manual")}>
                  Back
                </Button>
                <Button onClick={() => void openLeaks()}>Continue</Button>
              </DialogFooter>
            </>
          ) : null}
          {step === "leaks" ? (
            <>
              <DialogHeader>
                <DialogTitle>Credential check</DialogTitle>
                <DialogDescription>
                  Templates never include secret values. Pasted credentials are checked here.
                </DialogDescription>
              </DialogHeader>
              <LeakStep
                leaks={leaks}
                acknowledged={acknowledged}
                onAcknowledged={setAcknowledged}
              />
              <DialogFooter>
                <Button variant="secondary" onClick={() => setStep("requirements")}>
                  Back
                </Button>
                {blockingLeaks.length === 0 ? (
                  <Button
                    disabled={!canContinueLeaks || pending}
                    onClick={() => void submitCreate()}
                  >
                    {pending ? <Spinner className="text-current" /> : null}
                    Create template
                  </Button>
                ) : null}
              </DialogFooter>
            </>
          ) : null}
          {step === "done" && createdUrl ? (
            <>
              <DialogHeader>
                <DialogTitle>Template ready</DialogTitle>
                <DialogDescription>
                  Anyone with this link can view the copy. The workflow itself is unchanged.
                </DialogDescription>
              </DialogHeader>
              <CopyLinkRow url={createdUrl} />
              <DialogFooter>
                <Button onClick={() => setCreateOpen(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TemplateUpdateWarningDialog({
  open,
  reason,
  pending,
  onOpenChange,
  onAcknowledge,
}: {
  open: boolean;
  reason: string;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onAcknowledge: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const warning = reason.includes("confirm you want to continue");

  useEffect(() => {
    if (open) setAcknowledged(false);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Workflow published</DialogTitle>
          <DialogDescription>
            The workflow was published, but the template was not updated. {reason}
          </DialogDescription>
        </DialogHeader>
        {warning ? (
          <div className="flex items-start gap-2">
            <Checkbox
              id="acknowledge-publish-template-warnings"
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
            />
            <Label
              htmlFor="acknowledge-publish-template-warnings"
              className="text-fg-secondary font-normal"
            >
              I understand these values will be copied into the template
            </Label>
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>Close</DialogClose>
          {warning ? (
            <Button disabled={!acknowledged || pending} onClick={onAcknowledge}>
              {pending ? <Spinner className="text-current" /> : null}
              Update template
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
