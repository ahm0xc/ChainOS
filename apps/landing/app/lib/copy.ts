export function bindCopy(button: HTMLButtonElement) {
  let timer: number | undefined;

  async function copy() {
    await navigator.clipboard.writeText(button.dataset.copy ?? "");
    button.setAttribute("data-state", "done");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => button.setAttribute("data-state", "pending"), 1600);
  }

  button.addEventListener("click", copy);
  return () => {
    window.clearTimeout(timer);
    button.removeEventListener("click", copy);
  };
}
