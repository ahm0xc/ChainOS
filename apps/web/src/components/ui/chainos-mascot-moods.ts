type MascotMood =
  | "idle"
  | "wave"
  | "working"
  | "thinking"
  | "connecting"
  | "searching"
  | "waiting"
  | "approved"
  | "success"
  | "error"
  | "disconnected"
  | "asleep"
  | "delighted"
  | "hiding";

type HandSprite =
  | "rest"
  | "palm"
  | "point"
  | "offer"
  | "thumb"
  | "plug"
  | "socket"
  | "lens"
  | "clasp";

type EyeShape = "open" | "arc" | "closed" | "squeeze" | "droop" | "heart";

type Placement = { x: number; y: number; rotate?: number };

type HandPose = Placement & { sprite: HandSprite; motion?: string; hidden?: boolean };

type EyePose = { shape: EyeShape; scaleX?: number; scaleY?: number; round?: boolean };

type MascotPose = {
  label: string;
  body: Placement & { motion?: string };
  look?: { x: number; y: number };
  eyes: { left: EyePose; right: EyePose; motion?: string; dim?: boolean };
  left: HandPose;
  right: HandPose;
};

const restingHand: HandPose = { sprite: "rest", x: 37.6, y: 17 };
const openEyes = { left: { shape: "open" }, right: { shape: "open" } } as const;

const mascotPoses: Record<MascotMood, MascotPose> = {
  idle: {
    label: "Idle",
    body: { x: 0, y: 0 },
    eyes: openEyes,
    left: restingHand,
    right: restingHand,
  },
  wave: {
    label: "Waving",
    body: { x: -1, y: 0, rotate: -7 },
    eyes: openEyes,
    left: { sprite: "rest", x: 36, y: 21 },
    right: { sprite: "palm", x: 37, y: -19, motion: "mascot-wave" },
  },
  working: {
    label: "Working",
    body: { x: 0, y: -2, motion: "mascot-nod" },
    look: { x: 0, y: 4.5 },
    eyes: {
      left: { shape: "open", scaleY: 0.74 },
      right: { shape: "open", scaleY: 0.74 },
      motion: "mascot-read",
    },
    left: { sprite: "rest", x: 13, y: 24, motion: "mascot-type" },
    right: { sprite: "rest", x: 13, y: 24, motion: "mascot-type-offset" },
  },
  thinking: {
    label: "Thinking",
    body: { x: 0, y: 0, rotate: 3, motion: "mascot-ponder" },
    look: { x: 4, y: -3.5 },
    eyes: { left: { shape: "open", scaleX: 0.96, scaleY: 0.72 }, right: { shape: "open" } },
    left: { sprite: "rest", x: 34, y: 23 },
    right: { sprite: "point", x: 20, y: 27, rotate: -22, motion: "mascot-tap" },
  },
  connecting: {
    label: "Connecting",
    body: { x: 0, y: -3 },
    look: { x: 0, y: 4.5 },
    eyes: {
      left: { shape: "open", scaleY: 0.85 },
      right: { shape: "open", scaleY: 0.85 },
    },
    left: { sprite: "plug", x: 14.5, y: 25, motion: "mascot-plug" },
    right: { sprite: "socket", x: 14.5, y: 25, motion: "mascot-plug" },
  },
  searching: {
    label: "Searching",
    body: { x: 0, y: 0 },
    eyes: {
      left: { shape: "open", scaleX: 0.7, scaleY: 0.7 },
      right: { shape: "open", scaleX: 1.2, scaleY: 1.2 },
      motion: "mascot-scan",
    },
    left: { sprite: "rest", x: 34, y: 21 },
    right: { sprite: "lens", x: 11.5, y: 6, motion: "mascot-scan" },
  },
  waiting: {
    label: "Waiting for approval",
    body: { x: 0, y: 0 },
    eyes: {
      left: { shape: "open", scaleX: 1.18, scaleY: 1.02, round: true },
      right: { shape: "open", scaleX: 1.18, scaleY: 1.02, round: true },
    },
    left: { sprite: "point", x: 37, y: 12, motion: "mascot-beckon" },
    right: { sprite: "offer", x: 36, y: 17 },
  },
  approved: {
    label: "Approved",
    body: { x: 0, y: 0, rotate: 3, motion: "mascot-pop" },
    eyes: { left: { shape: "open" }, right: { shape: "arc" } },
    left: { sprite: "rest", x: 36, y: 20 },
    right: { sprite: "thumb", x: 37, y: 10, motion: "mascot-pop" },
  },
  success: {
    label: "Success",
    body: { x: 0, y: -1, rotate: -5, motion: "mascot-bounce" },
    eyes: { left: { shape: "arc" }, right: { shape: "arc" } },
    left: { sprite: "palm", x: 37, y: -18, motion: "mascot-cheer" },
    right: { sprite: "palm", x: 37, y: -20, motion: "mascot-cheer" },
  },
  error: {
    label: "Error",
    body: { x: 0, y: 2, rotate: -4, motion: "mascot-shake" },
    eyes: { left: { shape: "squeeze" }, right: { shape: "squeeze" } },
    left: { sprite: "rest", x: 27, y: -19, rotate: 24, motion: "mascot-shake" },
    right: { sprite: "rest", x: 27, y: -23, rotate: 24, motion: "mascot-shake" },
  },
  disconnected: {
    label: "Disconnected",
    body: { x: 0, y: 3, rotate: 4 },
    look: { x: 0, y: 3 },
    eyes: { left: { shape: "droop" }, right: { shape: "droop" }, dim: true },
    left: { sprite: "rest", x: 31, y: 30 },
    right: { sprite: "rest", x: 31, y: 32 },
  },
  asleep: {
    label: "Asleep",
    body: { x: 0, y: 1, rotate: 16, motion: "mascot-breathe" },
    look: { x: 0, y: 2 },
    eyes: { left: { shape: "closed" }, right: { shape: "closed" }, dim: true },
    left: { sprite: "clasp", x: -18, y: 27, hidden: true },
    right: { sprite: "clasp", x: 20, y: 27, rotate: 24, motion: "mascot-breathe" },
  },
  delighted: {
    label: "Delighted",
    body: { x: 0, y: -2, motion: "mascot-sway" },
    eyes: {
      left: { shape: "heart" },
      right: { shape: "heart" },
      motion: "mascot-heartbeat",
    },
    left: { sprite: "clasp", x: 0, y: 25, hidden: true },
    right: { sprite: "clasp", x: 0, y: 25, motion: "mascot-sway" },
  },
  hiding: {
    label: "Not looking",
    body: { x: 0, y: 1, rotate: -3 },
    eyes: {
      left: { shape: "open", scaleX: 0.4, scaleY: 0.4 },
      right: { shape: "open", scaleX: 0.4, scaleY: 0.4 },
    },
    left: { sprite: "rest", x: 8.5, y: -0.5, rotate: 165 },
    right: { sprite: "rest", x: 8.5, y: -0.5, rotate: 165 },
  },
};

const mascotMoods = Object.keys(mascotPoses) as MascotMood[];

export {
  mascotMoods,
  mascotPoses,
  type EyePose,
  type EyeShape,
  type HandPose,
  type HandSprite,
  type MascotMood,
};
