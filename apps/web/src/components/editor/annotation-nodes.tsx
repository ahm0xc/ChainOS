import {
  annotationColors,
  annotationSizeMax,
  noteTextMax,
  sectionTitleMax,
  videoUrlMax,
} from "@repo/engine/graph";
import type { AnnotationColor } from "@repo/engine/graph";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { NodeResizer, NodeToolbar, Position, useReactFlow } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { cn } from "cn";
import { useState } from "react";
import type { KeyboardEvent } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Markdown } from "~/components/ui/markdown";
import { annotationMinSize } from "~/lib/workflows/annotations";
import { youtubeEmbedUrlOf } from "~/lib/workflows/youtube";

import { useCanvas } from "./canvas-context";
import { sectionHandleClass } from "./graph-model";
import type { NoteFlowNode, SectionFlowNode, VideoFlowNode } from "./graph-model";

// The toolbar takes its node's z-index by default, and annotations sit below workflow nodes.
const toolbarStyle = { zIndex: 2000 };

const colorLabels: Record<AnnotationColor, string> = {
  gray: "Gray",
  amber: "Amber",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
  red: "Red",
};

const swatchClasses: Record<AnnotationColor, string> = {
  gray: "bg-tag-gray",
  amber: "bg-tag-amber",
  green: "bg-tag-green",
  blue: "bg-tag-blue",
  purple: "bg-tag-purple",
  red: "bg-tag-red",
};

const noteClasses: Record<AnnotationColor, string> = {
  gray: "border-tag-gray/30 bg-tag-gray/10",
  amber: "border-tag-amber/30 bg-tag-amber/10",
  green: "border-tag-green/30 bg-tag-green/10",
  blue: "border-tag-blue/30 bg-tag-blue/10",
  purple: "border-tag-purple/30 bg-tag-purple/10",
  red: "border-tag-red/30 bg-tag-red/10",
};

const sectionClasses: Record<AnnotationColor, string> = {
  gray: "border-tag-gray/45 bg-tag-gray/5",
  amber: "border-tag-amber/45 bg-tag-amber/5",
  green: "border-tag-green/45 bg-tag-green/5",
  blue: "border-tag-blue/45 bg-tag-blue/5",
  purple: "border-tag-purple/45 bg-tag-purple/5",
  red: "border-tag-red/45 bg-tag-red/5",
};

const titleClasses: Record<AnnotationColor, string> = {
  gray: "text-tag-gray",
  amber: "text-tag-amber",
  green: "text-tag-green",
  blue: "text-tag-blue",
  purple: "text-tag-purple",
  red: "text-tag-red",
};

function AnnotationToolbar({
  id,
  kind,
  color,
  onEdit,
}: {
  id: string;
  kind: "note" | "section" | "video";
  color: AnnotationColor;
  onEdit?: () => void;
}) {
  const canvas = useCanvas();
  const flow = useReactFlow();
  if (canvas.readOnly) return null;

  return (
    <NodeToolbar position={Position.Top} offset={8} style={toolbarStyle}>
      <div className="border-edge-card bg-surface-card shadow-menu flex items-center gap-1 rounded-[8px] border-[0.5px] p-1">
        {annotationColors.map((option) => (
          <button
            key={option}
            type="button"
            aria-label={colorLabels[option]}
            aria-pressed={option === color}
            className="aria-pressed:bg-surface-tile focus-visible:ring-ring/20 flex size-6 items-center justify-center rounded-[6px] outline-none focus-visible:ring-[3px]"
            onClick={() => canvas.onAnnotationChange?.(id, { color: option })}
          >
            <span className={cn("size-3 rounded-full", swatchClasses[option])} />
          </button>
        ))}
        <span aria-hidden className="bg-edge-row mx-0.5 h-4 w-[0.5px]" />
        {onEdit ? (
          <Button variant="ghost" size="icon-xs" aria-label="Change video link" onClick={onEdit}>
            <PenIcon />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Delete ${kind}`}
          onClick={() => void flow.deleteElements({ nodes: [{ id }] })}
        >
          <TrashBinTrashIcon />
        </Button>
      </div>
    </NodeToolbar>
  );
}

function AnnotationResizer({ selected }: { selected: boolean }) {
  const canvas = useCanvas();
  return (
    <NodeResizer
      isVisible={selected && !canvas.readOnly}
      minWidth={annotationMinSize.width}
      minHeight={annotationMinSize.height}
      maxWidth={annotationSizeMax}
      maxHeight={annotationSizeMax}
    />
  );
}

// React Flow reads the nowheel class in its own wheel listener further up the tree, so the class
// has to be set from a native listener on the note; a React onWheel would run too late.
function scrollNoteOverCanvasZoom(element: HTMLDivElement) {
  function handleWheel(event: WheelEvent) {
    const scrollable = element.scrollHeight > element.clientHeight;
    element.classList.toggle("nowheel", scrollable && !event.ctrlKey);
  }
  element.addEventListener("wheel", handleWheel, { passive: true });
  return () => element.removeEventListener("wheel", handleWheel);
}

export function NoteNode({ id, data, selected }: NodeProps<NoteFlowNode>) {
  const canvas = useCanvas();
  const [editing, setEditing] = useState(false);
  const editable = !canvas.readOnly;

  function commit(text: string) {
    setEditing(false);
    if (text !== data.text) canvas.onAnnotationChange?.(id, { text });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setEditing(false);
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      commit(event.currentTarget.value);
    }
  }

  return (
    <>
      <AnnotationToolbar id={id} kind="note" color={data.color} />
      <AnnotationResizer selected={selected} />
      <div
        data-selected={selected}
        className="bg-surface-card shadow-card data-[selected=true]:ring-ring/20 size-full rounded-[10px] data-[selected=true]:ring-[3px]"
        onDoubleClick={editable ? () => setEditing(true) : undefined}
      >
        <div
          className={cn(
            "size-full overflow-hidden rounded-[10px] border-[0.5px]",
            noteClasses[data.color],
          )}
        >
          {editing ? (
            <textarea
              autoFocus
              defaultValue={data.text}
              maxLength={noteTextMax}
              aria-label="Note text"
              placeholder="Write a note. Markdown works."
              className="nodrag nowheel nopan text-fg-primary placeholder:text-fg-muted block size-full resize-none bg-transparent p-3 text-[13px]/5 outline-none"
              onBlur={(event) => commit(event.currentTarget.value)}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <div ref={scrollNoteOverCanvasZoom} className="size-full overflow-y-auto p-3">
              {data.text.trim() ? (
                <Markdown>{data.text}</Markdown>
              ) : (
                <p className="text-fg-muted text-[13px]/5">
                  {editable ? "Double-click to write a note." : "Empty note"}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function SectionNode({ id, data, selected }: NodeProps<SectionFlowNode>) {
  const canvas = useCanvas();
  const [editing, setEditing] = useState(false);
  const editable = !canvas.readOnly;

  function commit(title: string) {
    setEditing(false);
    const next = title.trim();
    if (next !== data.title) canvas.onAnnotationChange?.(id, { title: next });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setEditing(false);
    }
    if (event.key === "Enter") {
      event.preventDefault();
      commit(event.currentTarget.value);
    }
  }

  return (
    <>
      <AnnotationToolbar id={id} kind="section" color={data.color} />
      <AnnotationResizer selected={selected} />
      <div
        data-selected={selected}
        className={cn(
          "data-[selected=true]:ring-ring/20 size-full rounded-[14px] border-[0.5px] data-[selected=true]:ring-[3px]",
          sectionClasses[data.color],
        )}
      >
        <div
          className={cn(
            sectionHandleClass,
            "pointer-events-auto flex h-10 items-center px-3.5",
            editable && "cursor-grab active:cursor-grabbing",
          )}
          onDoubleClick={editable ? () => setEditing(true) : undefined}
        >
          {editing ? (
            <input
              autoFocus
              defaultValue={data.title}
              maxLength={sectionTitleMax}
              aria-label="Section title"
              placeholder="Section title"
              className={cn(
                "nodrag nopan placeholder:text-fg-muted w-full min-w-0 bg-transparent text-[13px]/5 font-medium tracking-[-0.01em] outline-none",
                titleClasses[data.color],
              )}
              onBlur={(event) => commit(event.currentTarget.value)}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <span
              className={cn(
                "truncate text-[13px]/5 font-medium tracking-[-0.01em]",
                data.title ? titleClasses[data.color] : "text-fg-muted",
              )}
            >
              {data.title || (editable ? "Double-click to name this section" : "Section")}
            </span>
          )}
        </div>
      </div>
    </>
  );
}

export function VideoNode({ id, data, selected }: NodeProps<VideoFlowNode>) {
  const canvas = useCanvas();
  const editable = !canvas.readOnly;
  const embedUrl = youtubeEmbedUrlOf(data.url);
  const [editing, setEditing] = useState(editable && !data.url);
  const [invalid, setInvalid] = useState(false);

  function commit(value: string) {
    const url = value.trim();
    if (url && !youtubeEmbedUrlOf(url)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setEditing(false);
    if (url !== data.url) canvas.onAnnotationChange?.(id, { url });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setInvalid(false);
      setEditing(false);
    }
    if (event.key === "Enter") {
      event.preventDefault();
      commit(event.currentTarget.value);
    }
  }

  return (
    <>
      <AnnotationToolbar
        id={id}
        kind="video"
        color={data.color}
        onEdit={editable ? () => setEditing(true) : undefined}
      />
      <AnnotationResizer selected={selected} />
      <div
        data-selected={selected}
        className={cn(
          "bg-surface-card shadow-card data-[selected=true]:ring-ring/20 flex size-full flex-col overflow-hidden rounded-[10px] border-[0.5px] data-[selected=true]:ring-[3px]",
          noteClasses[data.color],
        )}
      >
        {editing ? (
          <div className="flex flex-1 flex-col justify-center gap-2 p-3">
            <Input
              autoFocus
              defaultValue={data.url}
              maxLength={videoUrlMax}
              aria-label="YouTube link"
              aria-invalid={invalid || undefined}
              placeholder="Paste a YouTube link"
              className="nodrag nopan"
              onBlur={(event) => commit(event.currentTarget.value)}
              onKeyDown={handleKeyDown}
            />
            <p className={cn("text-[12px]/4", invalid ? "text-status-down" : "text-fg-muted")}>
              {invalid ? "That is not a YouTube video link." : "Press Enter to embed the video."}
            </p>
          </div>
        ) : embedUrl ? (
          <>
            <div className="h-3 shrink-0 cursor-grab active:cursor-grabbing" />
            <iframe
              src={embedUrl}
              title="YouTube video"
              loading="lazy"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              className="nodrag nowheel min-h-0 w-full flex-1 border-0"
            />
          </>
        ) : (
          <div
            className="flex flex-1 items-center justify-center p-3"
            onDoubleClick={editable ? () => setEditing(true) : undefined}
          >
            <p className="text-fg-muted text-[13px]/5">
              {editable ? "Double-click to add a YouTube link." : "No video"}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
