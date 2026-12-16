import { defineIsland } from "@hamur/adapter-html";

export default defineIsland<Record<string, never>>({
  render: () => "",
  hydrate(el) {
    const header = el.closest("header");
    const toggle = header?.querySelector<HTMLButtonElement>('[aria-controls="mobile-menu"]');
    const menuLinks = [...(header?.querySelectorAll<HTMLAnchorElement>("#mobile-menu a") ?? [])];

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
    function onToggle() {
      setMenuOpen(!header?.hasAttribute("data-menu-open"));
    }
    function onClose() {
      setMenuOpen(false);
    }

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    toggle?.addEventListener("click", onToggle);
    for (const link of menuLinks) link.addEventListener("click", onClose);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
      toggle?.removeEventListener("click", onToggle);
      for (const link of menuLinks) link.removeEventListener("click", onClose);
    };
  },
});
