export function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function marker(root: Element) {
  return (key: string, state: string) =>
    root
      .querySelectorAll(`[data-step="${key}"]`)
      .forEach((element) => element.setAttribute("data-state", state));
}
