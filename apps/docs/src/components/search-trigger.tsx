import search from "../assets/search.svg?raw";
import { Icon } from "./icon.tsx";

export function SearchTrigger({ expanded = false }: { expanded?: boolean }) {
  return (
    <button
      className={expanded ? "search-trigger expanded" : "search-trigger"}
      type="button"
      aria-label="Search the docs"
      aria-haspopup="dialog"
    >
      {expanded ? <Icon svg={search} /> : null}
      <span className="search-label">Search</span>
      {expanded ? null : (
        <kbd className="search-key">
          <span className="key-mac">⌘ K</span>
          <span className="key-other">Ctrl K</span>
        </kbd>
      )}
    </button>
  );
}
