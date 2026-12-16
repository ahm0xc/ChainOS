export function inView(element: Element, threshold: number, onEnter?: () => void) {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      element.setAttribute("data-inview", "");
      observer.disconnect();
      onEnter?.();
    },
    { threshold },
  );
  observer.observe(element);
  return () => observer.disconnect();
}

export const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
