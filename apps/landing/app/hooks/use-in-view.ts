import { useEffect, useEffectEvent, useRef } from "react";

export function useInView<T extends Element>(threshold: number, onEnter?: () => void) {
  const ref = useRef<T>(null);
  const enter = useEffectEvent(() => onEnter?.());

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        element.setAttribute("data-inview", "");
        observer.disconnect();
        enter();
      },
      { threshold },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold]);

  return ref;
}
