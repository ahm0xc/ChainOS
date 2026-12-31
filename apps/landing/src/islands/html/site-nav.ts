import { defineIsland } from "@hamur/adapter-html";

const closeDelay = 160;
const highlightDelay = 80;

function setupHighlight(content: HTMLElement, signal: AbortSignal) {
  const highlight = content.querySelector<HTMLElement>("[data-nav-highlight]");
  let active: HTMLElement | null = null;
  let clearTimer = 0;

  function clear() {
    window.clearTimeout(clearTimer);
    active?.removeAttribute("data-active");
    active = null;
    highlight?.removeAttribute("data-visible");
  }

  function moveTo(link: HTMLElement) {
    window.clearTimeout(clearTimer);
    if (!highlight || link === active) return;
    highlight.toggleAttribute("data-instant", !active);
    highlight.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
    highlight.style.width = `${link.offsetWidth}px`;
    highlight.style.height = `${link.offsetHeight}px`;
    highlight.setAttribute("data-visible", "");
    active?.removeAttribute("data-active");
    link.setAttribute("data-active", "");
    active = link;
  }

  function clearSoon() {
    window.clearTimeout(clearTimer);
    clearTimer = window.setTimeout(clear, highlightDelay);
  }

  content.addEventListener(
    "pointerover",
    (event) => {
      if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      const link = event.target.closest("a");
      if (link) moveTo(link);
      else clearSoon();
    },
    { signal },
  );
  content.addEventListener("pointerleave", clearSoon, { signal });

  return clear;
}

function setupDropdowns(header: Element) {
  const nav = header.querySelector("nav");
  const pill = header.querySelector<HTMLElement>("[data-nav-pill]");
  const shell = header.querySelector<HTMLElement>("[data-nav-shell]");
  const items = [...header.querySelectorAll("[data-nav-item]")];
  const listeners = new AbortController();
  const { signal } = listeners;
  let openItem: Element | null = null;
  let openedByHover = false;
  let closeTimer = 0;
  const clearHighlights = [...header.querySelectorAll<HTMLElement>("[data-nav-content]")].map(
    (content) => setupHighlight(content, signal),
  );

  function place(next: Element) {
    const button = next.querySelector("button");
    const content = next.querySelector<HTMLElement>("[data-nav-content]");
    if (pill && button) {
      pill.style.transform = `translateX(${button.offsetLeft}px)`;
      pill.style.width = `${button.offsetWidth}px`;
    }
    if (shell && content) shell.style.height = `${content.offsetHeight}px`;
    const nextIndex = items.indexOf(next);
    for (const [index, item] of items.entries()) {
      const side = index === nextIndex ? "current" : index < nextIndex ? "before" : "after";
      item.setAttribute("data-side", side);
    }
  }

  function open(next: Element | null) {
    window.clearTimeout(closeTimer);
    if (next === openItem) return;
    if (next) {
      nav?.toggleAttribute("data-instant", !openItem);
      place(next);
    }
    nav?.toggleAttribute("data-open", Boolean(next));
    for (const clearHighlight of clearHighlights) clearHighlight();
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
