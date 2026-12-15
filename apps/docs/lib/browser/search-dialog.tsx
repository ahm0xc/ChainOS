import { useHotkey } from "@tanstack/react-hotkeys";
import { Command } from "cmdk";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";

import { prepareEntries, searchEntries } from "./search-rank.ts";
import type { SearchEntry } from "./search-rank.ts";

const resultLimit = 24;
const allTab = "All";
const indexUrl = new URL("search-index.json", import.meta.url);

const loadEntries = (() => {
  let loading: Promise<SearchEntry[]> | undefined;
  return () => {
    loading ??= fetch(indexUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`search index ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
    return loading;
  };
})();

void loadEntries().catch(() => {});

const slugOf = (group: string) => group.toLowerCase().replace(/\s+/g, "-");

function groupsOf(entries: SearchEntry[]) {
  const segments = location.pathname.split("/");
  const groups = new Map<string, SearchEntry[]>();
  for (const entry of entries) {
    if (!entry.lead) continue;
    groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  }
  const matches = (group: string) => segments.includes(slugOf(group));
  return [...groups].sort(([a], [b]) => Number(matches(b)) - Number(matches(a)));
}

function tagOf(entry: SearchEntry, tab: string) {
  if (tab === allTab) return entry.lead ? entry.group : `${entry.group} · ${entry.page}`;
  return entry.lead ? "" : entry.page;
}

function Entry({
  entry,
  excerpt,
  tag = "",
  onSelect,
}: {
  entry: SearchEntry;
  excerpt?: string;
  tag?: string;
  onSelect: (url: string) => void;
}) {
  return (
    <Command.Item value={entry.url} onSelect={() => onSelect(entry.url)} className="search-item">
      <span className="search-item-head">
        <span className="search-item-title">{entry.title}</span>
        {tag ? <span className="search-item-page">{tag}</span> : null}
      </span>
      {excerpt ? <span className="search-item-excerpt">{excerpt}</span> : null}
    </Command.Item>
  );
}

function SearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [entries, setEntries] = useState<SearchEntry[]>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(allTab);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadEntries().then(setEntries, () => setFailed(true));
  }, []);

  const prepared = useMemo(() => (entries ? prepareEntries(entries) : []), [entries]);
  const tabs = useMemo(
    () => [allTab, ...new Set((entries ?? []).map((entry) => entry.group))],
    [entries],
  );
  const inTab = useMemo(
    () => prepared.filter((item) => tab === allTab || item.entry.group === tab),
    [prepared, tab],
  );
  const results = useMemo(() => searchEntries(inTab, query, resultLimit), [inTab, query]);
  const groups = useMemo(
    () => (entries ? groupsOf(entries).filter(([group]) => tab === allTab || group === tab) : []),
    [entries, tab],
  );

  const changeTab = (next: string) => {
    setTab(next);
    listRef.current?.scrollTo({ top: 0 });
  };

  const moveTab = (step: number) =>
    changeTab(tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length]!);

  const tabHotkey = { enabled: open, ignoreInputs: false } as const;
  useHotkey("Tab", () => moveTab(1), tabHotkey);
  useHotkey("Shift+Tab", () => moveTab(-1), tabHotkey);
  useHotkey("ArrowRight", () => moveTab(1), tabHotkey);
  useHotkey("ArrowLeft", () => moveTab(-1), tabHotkey);

  const changeOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
      setTab(allTab);
    }
    onOpenChange(next);
  };

  const select = (url: string) => {
    changeOpen(false);
    location.assign(url);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={changeOpen}
      label="Search the docs"
      shouldFilter={false}
      loop
      overlayClassName="search-overlay"
      contentClassName="search-dialog"
      className="search-command"
    >
      <Command.Input
        value={query}
        onValueChange={setQuery}
        placeholder="Search the docs"
        className="search-input"
      />
      <div className="search-tabs" role="tablist" aria-label="Docs section">
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={name === tab}
            tabIndex={-1}
            className="search-tab"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => changeTab(name)}
          >
            {name}
          </button>
        ))}
        <kbd className="search-hint" aria-hidden="true">
          Tab
        </kbd>
      </div>
      <Command.List ref={listRef} className="search-list">
        {failed ? <p className="search-status">Search is unavailable. Reload the page.</p> : null}
        {!failed && !entries ? <p className="search-status">Loading…</p> : null}
        {entries && query.trim() && results.length === 0 ? (
          <p className="search-status">No results for “{query.trim()}”.</p>
        ) : null}
        {query.trim()
          ? results.map(({ entry, excerpt }) => (
              <Entry
                key={entry.url}
                entry={entry}
                excerpt={excerpt}
                tag={tagOf(entry, tab)}
                onSelect={select}
              />
            ))
          : groups.map(([group, pages]) => {
              const items = pages.map((entry) => (
                <Entry key={entry.url} entry={entry} onSelect={select} />
              ));
              return tab === allTab ? (
                <Command.Group key={group} heading={group} className="search-group">
                  {items}
                </Command.Group>
              ) : (
                items
              );
            })}
      </Command.List>
      <div className="search-footer" aria-hidden="true">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> to navigate
        </span>
        <span>
          <kbd>↵</kbd> to open
        </span>
        <span>
          <kbd>esc</kbd> to close
        </span>
      </div>
    </Command.Dialog>
  );
}

let root: Root | undefined;

function render(open: boolean) {
  if (!root) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  root.render(<SearchDialog open={open} onOpenChange={render} />);
}

export const openSearch = () => render(true);
