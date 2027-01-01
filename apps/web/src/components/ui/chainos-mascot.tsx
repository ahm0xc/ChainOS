import { cn } from "cn";
import * as React from "react";

import {
  type EyePose,
  type EyeShape,
  type HandPose,
  type HandSprite,
  type MascotMood,
  mascotPoses,
} from "~/components/ui/chainos-mascot-moods";

const spriteOrder: HandSprite[] = [
  "rest",
  "palm",
  "point",
  "offer",
  "thumb",
  "plug",
  "socket",
  "lens",
  "clasp",
];

const eyeGlyphs: Record<Exclude<EyeShape, "open">, React.ReactNode> = {
  arc: <path d="M18 62a32 32 0 0 1 64 0" />,
  closed: <path d="M18 50a32 18 0 0 0 64 0" />,
  squeeze: <path d="M26 24l48 26l-48 26" />,
  droop: <path d="M16 48l66 -8a33 30 0 0 1 -66 8Z" fill="currentColor" strokeWidth="4" />,
  heart: (
    <path
      d="M50 84C24 66 12 52 12 36A19 19 0 0 1 50 30A19 19 0 0 1 88 36C88 52 76 66 50 84Z"
      fill="currentColor"
      strokeWidth="4"
    />
  ),
};

function place(x: number, y: number, rotate = 0) {
  return `translate(${x}cqw, ${y}cqw) rotate(${rotate}deg)`;
}

function spritePosition(sprite: HandSprite) {
  const index = spriteOrder.indexOf(sprite);
  return `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%`;
}

function Hand({ side, pose }: { side: "left" | "right"; pose: HandPose }) {
  const mirror = side === "left" ? -1 : 1;

  return (
    <div
      className={cn("mascot-move absolute inset-0", pose.hidden && "opacity-0")}
      style={{ transform: place(pose.x * mirror, pose.y) }}
    >
      <div className="mascot-drift absolute inset-0">
        <div
          className="mascot-move absolute inset-0"
          style={{ transform: `scaleX(${mirror}) rotate(${pose.rotate ?? 0}deg)` }}
        >
          <div className={cn("absolute inset-0", pose.motion)}>
            <div
              key={pose.sprite}
              className="mascot-swap absolute top-1/2 left-1/2 -mt-[19.53cqw] -ml-[19.53cqw] size-[39.06cqw] bg-[url(/images/mascot/hands.webp)] bg-[length:300%_300%]"
              style={{ backgroundPosition: spritePosition(pose.sprite) }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function Eye({ side, pose }: { side: "left" | "right"; pose: EyePose }) {
  const open = pose.shape === "open";

  return (
    <div
      className={cn(
        "absolute top-1/2 -mt-[6.5cqw] size-[12cqw]",
        side === "left" ? "left-[36.2%]" : "left-[51.8%]",
      )}
    >
      <div
        className={cn(
          "mascot-eye bg-mascot-eye absolute inset-x-[11%] inset-y-[5%]",
          pose.round ? "rounded-[50%]" : "rounded-[42%/38%]",
          !open && "opacity-0",
        )}
        style={{ transform: `scale(${pose.scaleX ?? 1}, ${open ? (pose.scaleY ?? 1) : 0.1})` }}
      />
      {pose.shape !== "open" && (
        <svg
          key={pose.shape}
          viewBox="0 0 100 100"
          fill="none"
          stroke="currentColor"
          strokeWidth="17"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn(
            "text-mascot-eye absolute inset-0 size-full",
            side === "right" && "-scale-x-100",
          )}
        >
          <g className="mascot-swap">{eyeGlyphs[pose.shape]}</g>
        </svg>
      )}
    </div>
  );
}

function ChainosMascot({
  mood = "idle",
  size = 160,
  crop = "full",
  animated = true,
  interactive = false,
  className,
  style,
  onPointerDown,
  ...props
}: Omit<React.ComponentProps<"div">, "children" | "ref"> & {
  mood?: MascotMood;
  size?: number | string;
  crop?: "full" | "head";
  animated?: boolean;
  interactive?: boolean;
}) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const figureRef = React.useRef<HTMLDivElement>(null);
  const pose = mascotPoses[mood];
  const head = crop === "head";
  const responsive = animated && interactive;

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || !responsive || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    function followPointer(event: PointerEvent) {
      if (!root) {
        return;
      }
      const bounds = root.getBoundingClientRect();
      const x = event.clientX - bounds.left - bounds.width / 2;
      const y = event.clientY - bounds.top - bounds.height / 2;
      const distance = Math.hypot(x, y) || 1;
      const reach = Math.min(distance / (bounds.width || 1), 1);
      root.style.setProperty("--mascot-look-x", String((x / distance) * reach));
      root.style.setProperty("--mascot-look-y", String((y / distance) * reach));
    }

    window.addEventListener("pointermove", followPointer, { passive: true });
    return () => {
      window.removeEventListener("pointermove", followPointer);
      root.style.removeProperty("--mascot-look-x");
      root.style.removeProperty("--mascot-look-y");
    };
  }, [responsive]);

  function poke(event: React.PointerEvent<HTMLDivElement>) {
    onPointerDown?.(event);
    if (!responsive || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    figureRef.current?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.08, 0.88)", offset: 0.25 },
        { transform: "scale(0.96, 1.06)", offset: 0.55 },
        { transform: "scale(1)" },
      ],
      { duration: 420, easing: "ease-out" },
    );
  }

  return (
    <div
      ref={rootRef}
      role="img"
      aria-label={`Chainos mascot, ${pose.label.toLowerCase()}`}
      data-slot="chainos-mascot"
      data-mood={mood}
      data-animated={animated}
      className={cn("mascot relative shrink-0 select-none", className)}
      style={{ width: size, height: size, ...style }}
      onPointerDown={poke}
      {...props}
    >
      <div className={cn("@container absolute", head ? "-inset-[23%]" : "inset-0")}>
        <div ref={figureRef} className="absolute inset-0">
          <div
            className="mascot-move absolute inset-0"
            style={{ transform: place(pose.body.x, pose.body.y, pose.body.rotate) }}
          >
            <div className="mascot-float absolute inset-0">
              <div className={cn("absolute inset-0", pose.body.motion)}>
                <img
                  src="/images/mascot/body.webp"
                  alt=""
                  draggable={false}
                  className="absolute top-[24.41%] left-[16.41%] w-[66.41%] max-w-none"
                />
                <div
                  className={cn("mascot-gaze absolute inset-0", pose.eyes.dim && "opacity-60")}
                  style={
                    {
                      "--mascot-rest-x": pose.look?.x ?? 0,
                      "--mascot-rest-y": pose.look?.y ?? 0,
                    } as React.CSSProperties
                  }
                >
                  <div className={cn("absolute inset-0", pose.eyes.motion)}>
                    <div className="mascot-blink absolute inset-0">
                      <Eye side="left" pose={pose.eyes.left} />
                      <Eye side="right" pose={pose.eyes.right} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {!head && (
            <>
              <Hand side="left" pose={pose.left} />
              <Hand side="right" pose={pose.right} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export { ChainosMascot };
