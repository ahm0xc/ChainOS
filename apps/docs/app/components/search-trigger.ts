import search from "../icons/search.svg?raw";
import { icon } from "./icon.ts";

export function searchTrigger() {
  return `<button class="search-trigger" type="button" aria-label="Search the docs" aria-haspopup="dialog">${icon(search, "search-icon")}<span class="search-label">Search</span><kbd class="search-key"><span class="key-mac">⌘K</span><span class="key-other">Ctrl+K</span></kbd></button>`;
}
