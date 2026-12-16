import { bind, play, setEnabled, setTheme, unlock } from "cuelume";
import type { PlayOptions, SoundName } from "cuelume";
import { useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "sounds";
const listeners = new Set<() => void>();

setTheme("press");
setEnabled(false);

function getSoundsEnabled() {
  return localStorage.getItem(STORAGE_KEY) === "on";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSoundsEnabled(enabled: boolean) {
  localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  setEnabled(enabled);
  if (enabled) void unlock().then(() => play("toggle"));
  listeners.forEach((listener) => listener());
}

export function playSound(name: SoundName, options?: PlayOptions) {
  play(name, options);
}

export function useSoundsEnabled() {
  return useSyncExternalStore(subscribe, getSoundsEnabled, () => false);
}

export function useSounds() {
  useEffect(() => {
    setEnabled(getSoundsEnabled());
    return bind();
  }, []);
}
