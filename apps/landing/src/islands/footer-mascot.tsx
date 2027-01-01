import { useEffect, useRef, useState } from "react";

import { ChainosMascot } from "../components/chainos-mascot.tsx";

const drowsyAfter = 1800;

export default function FooterMascot() {
  const [awake, setAwake] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  function wake() {
    window.clearTimeout(timerRef.current);
    setAwake(true);
  }

  function doze() {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setAwake(false), drowsyAfter);
  }

  return (
    <ChainosMascot
      mood={awake ? "wave" : "asleep"}
      size="100%"
      onPointerEnter={wake}
      onPointerLeave={doze}
    />
  );
}
