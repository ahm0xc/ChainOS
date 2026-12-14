import type { HtmlIsland } from "@hamur/adapter-html";

export default {
  render: () => "",
  hydrate(el) {
    const header = el.closest("header");

    function onScroll() {
      header?.toggleAttribute("data-scrolled", window.scrollY > 24);
    }

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  },
} satisfies HtmlIsland<Record<string, never>>;
