import { detectPlatform, getHotkeyManager } from "@tanstack/hotkeys";

let searchModule: Promise<{ openSearch(): void }> | undefined;

function loadSearch() {
  searchModule ??= import("./search-dialog.tsx").catch((error: unknown) => {
    searchModule = undefined;
    throw error;
  });
  return searchModule;
}

function openSearch() {
  void loadSearch().then((search) => search.openSearch());
}

export function bindSearch() {
  const manager = getHotkeyManager();
  manager.register("Mod+K", openSearch, { ignoreInputs: false });
  manager.register("/", openSearch);

  document.documentElement.dataset.platform = detectPlatform();

  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest(".search-trigger")) openSearch();
  });

  document.addEventListener("pointerover", (event) => {
    if (event.target instanceof Element && event.target.closest(".search-trigger"))
      void loadSearch().catch(() => {});
  });
}
