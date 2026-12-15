const themeKey = "starlight-theme";
const menuScrollKey = "docs-menu-scroll";
const feedbackFor = 1500;
const feedbackGone = 2500;

function applyStoredTheme() {
  const stored = localStorage.getItem(themeKey);
  const theme =
    stored || (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
}

function toggleTheme() {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  localStorage.setItem(themeKey, next);
}

function toggleMenu(toggle: Element) {
  const open = toggle.closest("[data-docs-nav]")?.toggleAttribute("data-open") ?? false;
  toggle.setAttribute("aria-expanded", String(open));
}

function selectTab(next: HTMLElement) {
  const group = next.closest(".tabs");
  if (!group) return;
  for (const tab of group.querySelectorAll<HTMLElement>(":scope > .tablist-wrapper [role=tab]")) {
    const selected = tab === next;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const panel = group.querySelector<HTMLElement>(
      `:scope > #${CSS.escape(tab.getAttribute("href")!.slice(1))}`,
    );
    if (panel) panel.hidden = !selected;
  }
  next.focus();
}

function moveTab(event: KeyboardEvent, current: HTMLElement) {
  const tabs = [
    ...(current.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[role=tab]") ?? []),
  ];
  const at = tabs.indexOf(current);
  const target = {
    ArrowLeft: tabs[at - 1] ?? tabs.at(-1),
    ArrowRight: tabs[at + 1] ?? tabs[0],
    Home: tabs[0],
    End: tabs.at(-1),
  }[event.key];
  if (!target) return;
  event.preventDefault();
  selectTab(target);
}

async function copyCode(button: HTMLButtonElement) {
  const code = (button.dataset.code ?? "").replace(/\u007f/g, "\n");
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    return;
  }
  const live = button.parentElement?.querySelector("[aria-live]");
  if (!live || live.querySelector(".feedback")) return;
  const feedback = document.createElement("div");
  feedback.className = "feedback";
  feedback.textContent = button.dataset.copied ?? "Copied!";
  live.append(feedback);
  requestAnimationFrame(() => feedback.classList.add("show"));
  setTimeout(() => feedback.classList.remove("show"), feedbackFor);
  setTimeout(() => feedback.remove(), feedbackGone);
}

function markScrollableCode() {
  for (const pre of document.querySelectorAll<HTMLElement>(".expressive-code pre")) {
    if (pre.scrollWidth > pre.clientWidth) {
      pre.tabIndex = 0;
      pre.setAttribute("role", "region");
    } else {
      pre.removeAttribute("tabindex");
      pre.removeAttribute("role");
    }
  }
}

function saveMenuScroll() {
  const menu = document.querySelector(".docs-menu");
  if (menu) sessionStorage.setItem(menuScrollKey, String(menu.scrollTop));
}

function restoreMenuScroll() {
  const menu = document.querySelector(".docs-menu");
  const saved = Number(sessionStorage.getItem(menuScrollKey));
  if (menu && saved) menu.scrollTop = saved;
}

applyStoredTheme();

document.addEventListener("DOMContentLoaded", () => {
  restoreMenuScroll();
  markScrollableCode();
});
window.addEventListener("pagehide", saveMenuScroll);
window.addEventListener("resize", markScrollableCode, { passive: true });

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target;
  if (target.closest(".theme-toggle")) return toggleTheme();
  const toggle = target.closest(".menu-toggle");
  if (toggle) return toggleMenu(toggle);
  const copy = target.closest<HTMLButtonElement>(".expressive-code .copy button");
  if (copy) void copyCode(copy);
});

document.addEventListener(
  "click",
  (event) => {
    const tab =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(".tabs [role=tab]")
        : null;
    if (!tab) return;
    event.preventDefault();
    selectTab(tab);
  },
  { capture: true },
);

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLElement && event.target.matches(".tabs [role=tab]"))
    moveTab(event, event.target);
});
