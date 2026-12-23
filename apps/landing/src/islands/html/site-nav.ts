import { defineIsland } from "@hamur/adapter-html";

export default defineIsland({
  render: () => "",
  hydrate(el: Element) {
    const header = el.closest("header");
    const toggle = header?.querySelector("[data-menu-toggle]");
    if (!header || !toggle) return;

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
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
      header.removeEventListener("click", onClick);
    };
  },
});
