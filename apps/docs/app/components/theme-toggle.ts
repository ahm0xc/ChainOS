import moon from "@phosphor-icons/core/assets/regular/moon.svg?raw";
import sun from "@phosphor-icons/core/assets/regular/sun.svg?raw";

import { icon } from "./icon.ts";

export function themeToggle() {
  return `<button class="theme-toggle" type="button" aria-label="Switch between light and dark theme">${icon(sun, "sun")}${icon(moon, "moon")}</button>`;
}
