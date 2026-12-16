import { definePlugin } from "hamur/app";

import { bindSearch } from "../components/search/search-loader.ts";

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

function bindDocs() {
  applyStoredTheme();
  window.addEventListener("pagehide", saveMenuScroll);
  window.addEventListener("resize", markScrollableCode, { passive: true });

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    if (target.closest(".theme-toggle")) return toggleTheme();
    const copy = target.closest<HTMLButtonElement>(".expressive-code .copy button");
    if (copy) void copyCode(copy);
  });
}

function enhancePage() {
  restoreMenuScroll();
  markScrollableCode();
}

export default definePlugin((app) => {
  bindDocs();
  bindSearch();
  app.hooks.hook("app:mounted", enhancePage);
  app.hooks.hook("page:finish", enhancePage);
});
