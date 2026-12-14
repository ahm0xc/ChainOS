import { useState } from "react";

export function useLoaded<R extends { data: unknown; error: unknown }>(result: R) {
  const [last, setLast] = useState(result.data);
  if (result.error) throw result.error;
  if (result.data !== undefined && result.data !== last) setLast(result.data);
  return (result.data !== undefined ? result.data : last) as Exclude<R["data"], undefined>;
}
