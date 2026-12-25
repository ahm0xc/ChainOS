import moon from "../assets/moon.svg?raw";
import sun from "../assets/sun.svg?raw";
import { Icon } from "./icon.tsx";

export function ThemeToggle() {
  return (
    <button
      className="theme-toggle icon-button"
      type="button"
      aria-label="Switch between light and dark theme"
    >
      <Icon svg={sun} className="light-only" />
      <Icon svg={moon} className="dark-only" />
    </button>
  );
}
