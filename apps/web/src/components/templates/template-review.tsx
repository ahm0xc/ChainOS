import { ClipboardCheckIcon as ClipboardCheckBoldIcon } from "@solar-icons/react/bold/clipboard-check";
import { MagnifierIcon } from "@solar-icons/react/outline/magnifier";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";

import { Link } from "~/components/app/link";
import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody, PageHeader } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Markdown } from "~/components/ui/markdown";
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { Textarea } from "~/components/ui/textarea";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayTitle,
} from "~/components/ui/tray";
import { decideTemplateReview } from "~/lib/templates/functions";
import type { getTemplateReview, listTemplateReviews } from "~/lib/templates/functions";
import { templatePayloadOf } from "~/lib/templates/payload";
import {
  filterTemplateReviews,
  pageOfReviews,
  isReviewRequestType,
  reviewRequestTypes,
} from "~/lib/templates/review-filter";
import type { ReviewRequestType } from "~/lib/templates/review-filter";

import { ImportTemplateDialog } from "./import-template-dialog";
import { TemplateCanvas } from "./template-canvas";
import { categoryLabelOf, isTemplateCategory, templateCategories } from "./template-meta";
import { TemplateRequirements } from "./template-requirements";

export type TemplateReviewRow = Awaited<ReturnType<typeof listTemplateReviews>>[number];
export type TemplateReview = Awaited<ReturnType<typeof getTemplateReview>>;
export type TemplateReviewFilters = {
  q?: string;
  request?: ReviewRequestType;
  category?: string;
  page?: number;
};

type Decision = "approved" | "rejected";

const requestTypeLabels: Record<ReviewRequestType, string> = {
  new: "New listing",
  update: "Update",
};

function changeLabelOf(input: { approvedVersion: number | null }) {
  if (input.approvedVersion === null) return "New listing";
  return `Update to version ${input.approvedVersion}`;
}

function ReviewsTableHead() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Name</TableHead>
        <TableHead>Version</TableHead>
        <TableHead>Request</TableHead>
        <TableHead>Category</TableHead>
        <TableHead>Owner</TableHead>
        <TableHead>Created</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function ReviewsTableSkeleton() {
  return (
    <Table>
      <ReviewsTableHead />
      <TableBody>
        {["w-44", "w-32", "w-40", "w-28"].map((width) => (
          <TableRow key={width} className="hover:bg-transparent">
            <TableCell>
              <Skeleton className={`h-3 ${width}`} />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-8" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-[22px] w-20 rounded-[6px]" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-20" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-36" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-16" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ReviewsTable({ reviews }: { reviews: TemplateReviewRow[] }) {
  const router = useRouter();

  return (
    <Table>
      <ReviewsTableHead />
      <TableBody>
        {reviews.map((review) => (
          <TableRow
            key={review.versionId}
            className="cursor-pointer"
            onClick={() =>
              void router.navigate({
                to: "/review-templates/$versionId",
                params: { versionId: review.versionId },
              })
            }
          >
            <TableCell className="text-fg-primary max-w-[280px] truncate font-medium">
              <Link
                to="/review-templates/$versionId"
                params={{ versionId: review.versionId }}
                className="focus-visible:outline-ring truncate rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                onClick={(event) => event.stopPropagation()}
              >
                {review.name}
              </Link>
            </TableCell>
            <TableCell className="tabular-nums">{review.version}</TableCell>
            <TableCell>
              <Badge variant={review.approvedVersion === null ? "info" : "secondary"}>
                {changeLabelOf(review)}
              </Badge>
            </TableCell>
            <TableCell>{categoryLabelOf(review.category) ?? "None"}</TableCell>
            <TableCell className="max-w-[240px] truncate">{review.ownerEmail}</TableCell>
            <TableCell>
              <TimeAgo timestamp={review.createdAt} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ReviewFilterBar({
  filters,
  onFiltersChange,
}: {
  filters: TemplateReviewFilters;
  onFiltersChange: (patch: TemplateReviewFilters) => void;
}) {
  const [draft, setDraft] = useState(filters.q ?? "");
  const queryTimer = useRef<number>(0);

  useEffect(() => {
    setDraft(filters.q ?? "");
  }, [filters.q]);

  useEffect(() => {
    return () => window.clearTimeout(queryTimer.current);
  }, []);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <InputGroup className="w-full sm:w-64">
        <InputGroupAddon>
          <MagnifierIcon />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          aria-label="Search reviews"
          placeholder="Search owner, template or creator"
          value={draft}
          autoComplete="off"
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            window.clearTimeout(queryTimer.current);
            queryTimer.current = window.setTimeout(() => onFiltersChange({ q: value }), 200);
          }}
        />
      </InputGroup>
      <NativeSelect
        aria-label="Request"
        value={filters.request ?? "all"}
        onChange={(event) => {
          const value = event.target.value;
          onFiltersChange({ request: isReviewRequestType(value) ? value : undefined });
        }}
      >
        <NativeSelectOption value="all">All requests</NativeSelectOption>
        {reviewRequestTypes.map((type) => (
          <NativeSelectOption key={type} value={type}>
            {requestTypeLabels[type]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Category"
        value={filters.category ?? "all"}
        onChange={(event) => {
          const value = event.target.value;
          onFiltersChange({ category: isTemplateCategory(value) ? value : undefined });
        }}
      >
        <NativeSelectOption value="all">All categories</NativeSelectOption>
        {templateCategories.map((item) => (
          <NativeSelectOption key={item} value={item}>
            {categoryLabelOf(item)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

export function TemplateReviewList({
  reviews,
  filters = {},
  onFiltersChange = () => {},
}: {
  reviews?: TemplateReviewRow[];
  filters?: TemplateReviewFilters;
  onFiltersChange?: (patch: TemplateReviewFilters) => void;
}) {
  const isFiltered = Boolean(filters.q?.trim() || filters.request || filters.category);
  const shown = useMemo(
    () =>
      reviews &&
      filterTemplateReviews(reviews, {
        query: filters.q,
        request: filters.request,
        category: filters.category,
      }),
    [reviews, filters.q, filters.request, filters.category],
  );
  const paged = shown && pageOfReviews(shown, filters.page);

  return (
    <>
      <PageHeader title="Review templates" />
      <PageBody>
        <div className="flex min-w-0 flex-col gap-3">
          <ReviewFilterBar filters={filters} onFiltersChange={onFiltersChange} />
          <Tray>
            <TrayHeader>
              <ClipboardCheckBoldIcon />
              <TrayTitle>Waiting for review</TrayTitle>
              {reviews && shown && isFiltered && reviews.length > 0 && (
                <TrayDescription>
                  {shown.length} of {reviews.length} shown
                </TrayDescription>
              )}
            </TrayHeader>
            <TrayPanel>
              {!shown && <ReviewsTableSkeleton />}
              {paged && paged.items.length > 0 && <ReviewsTable reviews={paged.items} />}
              {reviews?.length === 0 && (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ClipboardCheckBoldIcon />
                    </EmptyMedia>
                    <EmptyTitle>Nothing to review</EmptyTitle>
                    <EmptyDescription>
                      A template shows up here when its owner asks to list a version in the
                      directory.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
              {reviews && reviews.length > 0 && shown?.length === 0 && (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ClipboardCheckBoldIcon />
                    </EmptyMedia>
                    <EmptyTitle>No reviews match</EmptyTitle>
                    <EmptyDescription>
                      Try a shorter search, or another request type or category.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        onFiltersChange({ q: undefined, request: undefined, category: undefined })
                      }
                    >
                      Clear filters
                    </Button>
                  </EmptyContent>
                </Empty>
              )}
            </TrayPanel>
            {paged && paged.pageCount > 1 && (
              <TrayFooter>
                <span className="text-fg-muted mr-auto text-[13px]/5 tabular-nums">
                  {paged.from} to {paged.to} of {paged.total}
                </span>
                <Button
                  variant="secondary"
                  disabled={paged.page === 1}
                  onClick={() => onFiltersChange({ page: paged.page - 1 })}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={paged.page === paged.pageCount}
                  onClick={() => onFiltersChange({ page: paged.page + 1 })}
                >
                  Next
                </Button>
              </TrayFooter>
            )}
          </Tray>
        </div>
      </PageBody>
    </>
  );
}

function DecisionDialog({
  review,
  decision,
  onClose,
}: {
  review: TemplateReview;
  decision: Decision | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision) return;
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    if (decision === "rejected" && !note) return;
    startTransition(async () => {
      try {
        await decideTemplateReview({
          data:
            decision === "rejected"
              ? { versionId: review.versionId, decision, note }
              : { versionId: review.versionId, decision },
        });
        onClose();
        notifySuccess(
          decision === "approved"
            ? `Approved ${review.name} version ${review.version}`
            : `Rejected ${review.name} version ${review.version}`,
        );
        await router.navigate({ to: "/review-templates" });
      } catch (error) {
        notifyError("Couldn’t save the review", error);
        await router.invalidate();
      }
    });
  }

  return (
    <Dialog
      open={decision !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {decision === "rejected" ? "Reject this version" : "Approve this version"}
            </DialogTitle>
            <DialogDescription>
              {decision === "rejected"
                ? "The owner gets an email with your note. The directory keeps showing the last approved version, if there is one."
                : `Version ${review.version} of ${review.name} becomes the one shown in the directory, and the owner gets an email.`}
            </DialogDescription>
          </DialogHeader>
          {decision === "rejected" && (
            <Field>
              <FieldLabel htmlFor="review-note">Note for the owner</FieldLabel>
              <Textarea
                id="review-note"
                name="note"
                placeholder="What needs to change before this can be listed"
                maxLength={1000}
                required
              />
            </Field>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button
              type="submit"
              variant={decision === "rejected" ? "destructive" : "default"}
              disabled={pending}
            >
              {decision === "rejected" ? "Reject" : "Approve"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function reviewStatusBadgeOf(review: TemplateReview) {
  if (review.reviewStatus === "approved") return <Badge variant="success">Approved</Badge>;
  if (review.reviewStatus === "rejected") return <Badge variant="destructive">Rejected</Badge>;
  if (review.reviewStatus === "pending") return <Badge variant="warning">Waiting for review</Badge>;
  return <Badge variant="secondary">Not submitted</Badge>;
}

export function TemplateReviewDetail({
  review,
  projects,
}: {
  review: TemplateReview;
  projects: ProjectChoice[];
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [decision, setDecision] = useState<Decision | null>(null);
  const category = categoryLabelOf(review.category);
  const isPending = review.reviewStatus === "pending";
  const cannotImport = review.missingNodeTypes.length > 0;
  const payload = useMemo(() => templatePayloadOf(review), [review]);

  return (
    <>
      <PageHeader title={review.name} parent={<Link to="/review-templates">Review templates</Link>}>
        <Button variant="secondary" disabled={cannotImport} onClick={() => setImportOpen(true)}>
          Try it
        </Button>
        {isPending && (
          <>
            <Button variant="secondary" onClick={() => setDecision("rejected")}>
              Reject
            </Button>
            <Button onClick={() => setDecision("approved")}>Approve</Button>
          </>
        )}
      </PageHeader>
      <PageBody>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">{review.summary}</p>
          <p className="text-fg-muted text-[12.5px]/[18px]">
            by {review.creatorName}
            {category ? ` · ${category}` : ""}
            {` · Version ${review.version}`}
            {` · ${changeLabelOf(review)}`}
          </p>
          <p className="text-fg-muted text-[12.5px]/[18px]">
            Owner {review.ownerName} ({review.ownerEmail}) · created{" "}
            <TimeAgo timestamp={review.createdAt} />
          </p>
          <div className="flex flex-wrap gap-1.5">
            {reviewStatusBadgeOf(review)}
            {!review.isShared && <Badge variant="warning">Share link is off</Badge>}
          </div>
        </div>
        {review.reviewStatus === "rejected" && review.reviewNote ? (
          <p className="text-fg-secondary text-[13px]/5 tracking-[-0.005em]">
            Reviewer note: {review.reviewNote}
          </p>
        ) : null}
        {cannotImport ? (
          <p className="text-fg-secondary text-[13px]/5 tracking-[-0.005em]">
            This version needs a newer version of ChainOS, so it cannot be tried here. Missing node
            types: {review.missingNodeTypes.join(", ")}.
          </p>
        ) : (
          <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
            Try it imports this exact version into one of your projects as a draft that is off.
          </p>
        )}
        <TemplateCanvas graph={review.graph} />
        {review.description.trim() ? (
          <Markdown>{review.description}</Markdown>
        ) : (
          <p className="text-fg-muted text-[13px]/5">This template has no description yet.</p>
        )}
        <TemplateRequirements
          graph={review.graph}
          requirements={review.requirements}
          notes={review.requirementNotes}
        />
      </PageBody>
      <ImportTemplateDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        projects={projects}
        defaultName={review.name}
        source={{ kind: "payload", payload }}
      />
      <DecisionDialog review={review} decision={decision} onClose={() => setDecision(null)} />
    </>
  );
}

export function TemplateReviewDetailPending() {
  return (
    <>
      <PageHeader title={undefined} parent={<Link to="/review-templates">Review templates</Link>} />
      <PageBody>
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-3 w-80 max-w-full" />
        <Skeleton className="h-[360px] w-full rounded-[10px]" />
        <Skeleton className="h-24 w-full" />
      </PageBody>
    </>
  );
}
