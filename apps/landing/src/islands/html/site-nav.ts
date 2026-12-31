import { defineIsland } from "@hamur/adapter-html";

const closeDelay = 160;

function setupDropdowns(header: Element) {
  const nav = header.querySelector("nav");
  const items = [...header.querySelectorAll("[data-nav-item]")];
  const listeners = new AbortController();
  const { signal } = listeners;
  let openItem: Element | null = null;
  let openedByHover = false;
  let closeTimer = 0;

  function open(next: Element | null) {
    window.clearTimeout(closeTimer);
    if (next === openItem) return;
    nav?.toggleAttribute("data-instant", Boolean(next && openItem));
    openItem = next;
    for (const item of items) {
      item.toggleAttribute("data-open", item === next);
      item.querySelector("button")?.setAttribute("aria-expanded", String(item === next));
    }
  }

  for (const item of items) {
    const button = item.querySelector("button");
    item.addEventListener(
      "pointerenter",
      (event) => {
        if (!(event instanceof PointerEvent) || event.pointerType !== "mouse") return;
        if (item !== openItem) openedByHover = true;
        open(item);
      },
      { signal },
    );
    item.addEventListener(
      "pointerleave",
      (event) => {
        if (!(event instanceof PointerEvent) || event.pointerType !== "mouse") return;
        window.clearTimeout(closeTimer);
        closeTimer = window.setTimeout(() => open(null), closeDelay);
      },
      { signal },
    );
    item.addEventListener(
      "focusout",
      (event) => {
        if (!(event instanceof FocusEvent) || !(event.relatedTarget instanceof Node)) return;
        if (item === openItem && !item.contains(event.relatedTarget)) open(null);
      },
      { signal },
    );
    item.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Element && event.target.closest("a")) open(null);
      },
      { signal },
    );
    button?.addEventListener(
      "click",
      () => {
        open(item === openItem && !openedByHover ? null : item);
        openedByHover = false;
      },
      { signal },
    );
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Node && !openItem?.contains(event.target)) open(null);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !openItem) return;
      if (openItem.contains(document.activeElement)) openItem.querySelector("button")?.focus();
      open(null);
    },
    { signal },
  );

  return () => {
    window.clearTimeout(closeTimer);
    open(null);
    listeners.abort();
  };
}

export default defineIsland({
  render: () => "",
  hydrate(el: Element) {
    const header = el.closest("header");
    const toggle = header?.querySelector("[data-menu-toggle]");
    if (!header || !toggle) return;
    const teardownDropdowns = setupDropdowns(header);

    function setMenuOpen(open: boolean) {
      header?.toggleAttribute("data-menu-open", open);
      toggle?.setAttribute("aria-expanded", String(open));
    }
    function onScroll() {
      header?.toggleAttribute("data-scrolled", window.scrollY > 24);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    function onClick(event: Event) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-menu-toggle]")) {
        setMenuOpen(!header?.hasAttribute("data-menu-open"));
      } else if (event.target.closest("#mobile-menu a")) {
        setMenuOpen(false);
      }
    }

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    header.addEventListener("click", onClick);
    return () => {
      teardownDropdowns();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
      header.removeEventListener("click", onClick);
    };
  },
});
