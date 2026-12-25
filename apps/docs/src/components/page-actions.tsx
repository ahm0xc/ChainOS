import { useSiteConfig } from "@hamur/adapter-react";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { CheckIcon } from "@solar-icons/react/outline/check";
import { CopyIcon } from "@solar-icons/react/outline/copy";
import { DocumentTextIcon } from "@solar-icons/react/outline/document-text";
import { LinkIcon } from "@solar-icons/react/outline/link";
import { useRef } from "react";

import { rawPathOf } from "../lib/page-links.ts";
import { AnthropicIcon, OpenaiIcon } from "./brand-icons.tsx";
import { Menu } from "./menu.tsx";

const copiedFor = 1500;

async function readPage(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`raw page ${response.status}`);
  return new Blob([await response.text()], { type: "text/plain" });
}

export function PageActions({ path }: { path: string }) {
  const copyRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const site = useSiteConfig();
  const rawPath = rawPathOf(path);
  const rawUrl = new URL(rawPath, site.url).href;
  const question = encodeURIComponent(`Read ${rawUrl} so I can ask questions about it.`);

  const copy = async (content: string | Promise<Blob>) => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": content })]);
    } catch {
      if (statusRef.current) statusRef.current.textContent = "Could not copy";
      return;
    }
    copyRef.current?.setAttribute("data-copied", "");
    if (statusRef.current) statusRef.current.textContent = "Copied";
    setTimeout(() => {
      copyRef.current?.removeAttribute("data-copied");
      if (statusRef.current) statusRef.current.textContent = "";
    }, copiedFor);
  };

  return (
    <div className="page-actions print:hidden">
      <button
        ref={copyRef}
        type="button"
        className="page-action copy-page"
        aria-label="Copy page as Markdown"
        title="Copy page as Markdown"
        onClick={() => void copy(readPage(rawPath))}
      >
        <CopyIcon className="copy-idle" aria-hidden="true" />
        <CheckIcon className="copy-done" aria-hidden="true" />
      </button>
      <Menu
        label="More page actions"
        triggerClassName="page-action"
        trigger={<AltArrowDownIcon aria-hidden="true" />}
        align="end"
      >
        <button type="button" onClick={() => void copy(rawUrl)}>
          <LinkIcon aria-hidden="true" />
          Copy Markdown link
        </button>
        <a href={rawPath} target="_blank" rel="noopener">
          <DocumentTextIcon aria-hidden="true" />
          View as Markdown
        </a>
        <a
          href={`https://chatgpt.com/?hints=search&q=${question}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <OpenaiIcon />
          Open in ChatGPT
        </a>
        <a href={`https://claude.ai/new?q=${question}`} target="_blank" rel="noopener noreferrer">
          <AnthropicIcon />
          Open in Claude
        </a>
      </Menu>
      <span className="sr-only" role="status" ref={statusRef} />
    </div>
  );
}
