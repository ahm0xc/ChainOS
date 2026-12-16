import search from "../assets/search.svg?raw";
import { Icon } from "./icon.tsx";

export function SearchTrigger() {
  return (
    <button
      className="search-trigger"
      type="button"
      aria-label="Search the docs"
      aria-haspopup="dialog"
    >
      <Icon svg={search} className="search-icon" />
      <span className="search-label">Search</span>
      <kbd className="search-key">
        <span className="key-mac">⌘K</span>
        <span className="key-other">Ctrl+K</span>
      </kbd>
    </button>
  );
}
