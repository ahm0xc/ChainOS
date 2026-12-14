import { useSyncExternalStore } from "react";

import { themeStorageKey } from "#shared/theme.ts";

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = themeStorageKey;
const listeners = new Set<() => void>();

function resolve(theme: Theme) {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getTheme(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTheme(theme: Theme) {
  localStorage.setItem(STORAGE_KEY, theme);
  document.documentElement.classList.toggle("dark", resolve(theme) === "dark");
  listeners.forEach((listener) => listener());
}

export function useTheme() {
  return useSyncExternalStore<Theme>(subscribe, getTheme, () => "dark");
}
