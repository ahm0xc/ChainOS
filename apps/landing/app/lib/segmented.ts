export function bindSegmented(root: HTMLElement, onChange: (id: string) => void) {
  const active = root.querySelector<HTMLElement>("[data-active]");
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("button[data-id]")];
  let value = buttons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.id;

  function clip() {
    const button = buttons.find((item) => item.dataset.id === value);
    if (!active || !button) return;
    const right = root.offsetWidth - button.offsetLeft - button.offsetWidth;
    active.style.clipPath = `inset(2px ${right}px 2px ${button.offsetLeft}px round 6px)`;
  }

  function select(id: string) {
    value = id;
    for (const button of buttons)
      button.setAttribute("aria-pressed", String(button.dataset.id === id));
    clip();
    onChange(id);
  }

  const listeners = buttons.map((button) => {
    const listener = () => select(button.dataset.id ?? "");
    button.addEventListener("click", listener);
    return () => button.removeEventListener("click", listener);
  });

  if (active) {
    active.style.transition = "none";
    clip();
    void active.offsetWidth;
    active.style.transition = "";
  }
  root.dataset.ready = "";
  const observer = new ResizeObserver(clip);
  observer.observe(root);
  return () => {
    observer.disconnect();
    for (const remove of listeners) remove();
  };
}
