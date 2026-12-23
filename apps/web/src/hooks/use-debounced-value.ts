import { useEffect, useState } from "react";

export function useDebouncedValue<T>(value: T, delayMs: number) {
  const [deferred, setDeferred] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDeferred(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return deferred;
}
