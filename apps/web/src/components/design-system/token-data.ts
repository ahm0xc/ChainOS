export type ColorGroup = {
  title: string;
  description: string;
  tokens: string[];
};

export const colorGroups: ColorGroup[] = [
  {
    title: "Core",
    description: "The semantic pairs every component falls back to.",
    tokens: [
      "background",
      "foreground",
      "card",
      "popover",
      "primary",
      "secondary",
      "muted",
      "accent",
      "destructive",
      "border",
      "input",
      "ring",
    ],
  },
  {
    title: "Surfaces",
    description: "Layered greys. Each step sits one level above the last.",
    tokens: [
      "surface-frame",
      "surface-sidebar",
      "surface-well",
      "surface-field",
      "surface-main",
      "surface-card",
      "surface-card-footer",
      "surface-canvas",
      "surface-hover",
      "surface-raised",
      "surface-tray",
      "surface-tray-panel",
      "surface-control",
      "surface-badge",
      "surface-pill",
      "surface-tile",
      "surface-avatar",
    ],
  },
  {
    title: "Text",
    description: "Five steps of emphasis, from headings down to placeholders.",
    tokens: ["fg-primary", "fg-secondary", "fg-tertiary", "fg-muted", "fg-faint"],
  },
  {
    title: "Edges",
    description: "Hairline borders, drawn at half a pixel.",
    tokens: [
      "edge",
      "edge-row",
      "edge-tabs",
      "edge-card",
      "edge-field",
      "edge-tray",
      "edge-control",
      "edge-strong",
      "edge-checkbox",
      "edge-tile",
      "edge-checkbox-hover",
      "edge-wire",
    ],
  },
  {
    title: "Brand",
    description: "The action blue, its gradient stops, tints, logo colour and mascot eyes.",
    tokens: [
      "brand-mark",
      "primary-from",
      "primary-to",
      "primary-hover-from",
      "brand",
      "brand-strong",
      "brand-soft",
      "brand-bg",
      "brand-border",
      "mascot-eye",
    ],
  },
  {
    title: "Promo",
    description: "A blue panel with white text, the same in both themes, for announcements.",
    tokens: ["promo", "promo-fg", "promo-fg-muted", "promo-edge"],
  },
  {
    title: "Status",
    description: "State of a machine, deploy or check.",
    tokens: ["status-live", "status-deploying", "status-pending", "status-down", "status-stopped"],
  },
  {
    title: "Tags",
    description: "Ten labels for user-assigned colour.",
    tokens: [
      "tag-gray",
      "tag-red",
      "tag-orange",
      "tag-amber",
      "tag-green",
      "tag-teal",
      "tag-blue",
      "tag-indigo",
      "tag-purple",
      "tag-pink",
    ],
  },
  {
    title: "Charts",
    description: "Series colours, in the order they are assigned.",
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
];

export type TypeStep = {
  name: string;
  usage: string;
  spec: string;
  className: string;
  sample: string;
};

export const typeScale: TypeStep[] = [
  {
    name: "Display",
    usage: "Marketing hero",
    spec: "64 / 68 · 500 · -0.035em",
    className: "text-[64px]/[68px] font-medium tracking-[-0.035em]",
    sample: "Every server.",
  },
  {
    name: "Heading",
    usage: "Section heading",
    spec: "32 / 40 · 500 · -0.02em",
    className: "text-[32px]/10 font-medium tracking-[-0.02em]",
    sample: "Bring the servers you already run",
  },
  {
    name: "Title",
    usage: "Page title",
    spec: "20 / 28 · 500 · -0.015em",
    className: "text-[20px]/7 font-medium tracking-[-0.015em]",
    sample: "General settings",
  },
  {
    name: "Subtitle",
    usage: "Empty states, feature titles",
    spec: "16 / 24 · 500 · -0.015em",
    className: "text-[16px]/6 font-medium tracking-[-0.015em]",
    sample: "Connect your first machine",
  },
  {
    name: "Overlay title",
    usage: "Dialogs, sheets",
    spec: "15 / 20 · 500 · -0.01em",
    className: "text-[15px]/5 font-medium tracking-[-0.01em]",
    sample: "New project",
  },
  {
    name: "Body",
    usage: "Controls, rows, menus",
    spec: "13 / 20 · 400 · -0.005em",
    className: "text-[13px]/5 tracking-[-0.005em]",
    sample: "Updates, backups and monitoring for the machines you run.",
  },
  {
    name: "Body strong",
    usage: "Labels, buttons, active rows",
    spec: "13 / 20 · 500 · -0.01em",
    className: "text-[13px]/5 font-medium tracking-[-0.01em]",
    sample: "Workspace name",
  },
  {
    name: "Small",
    usage: "Help text under a field",
    spec: "12.5 / 18 · 400 · -0.005em",
    className: "text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary",
    sample: "The address can’t be changed yet.",
  },
  {
    name: "Caption",
    usage: "Badges, meta",
    spec: "12 / 16 · 500",
    className: "text-[12px]/4 font-medium text-fg-muted",
    sample: "14 projects",
  },
  {
    name: "Overline",
    usage: "Group labels",
    spec: "11 / 14 · 500 · 0.08em · caps",
    className: "text-[11px]/3.5 font-medium tracking-[0.08em] text-fg-muted uppercase",
    sample: "Workspace",
  },
  {
    name: "Mono",
    usage: "Addresses, commands, keys",
    spec: "12.5 / 20 · Geist Mono",
    className: "font-mono text-[12.5px]/5 text-fg-secondary",
    sample: "curl -fsSL https://chainos.run/install.sh | sudo bash",
  },
];

export const radii = [
  { px: 4, usage: "Kbd" },
  { px: 5, usage: "Checkbox, count" },
  { px: 6, usage: "Badge, xs button" },
  { px: 7, usage: "Field, menu row" },
  { px: 8, usage: "Button, nav row" },
  { px: 10, usage: "Card, panel" },
  { px: 12, usage: "Menu, popover" },
  { px: 14, usage: "Tray, island" },
  { px: 16, usage: "Dialog" },
];

export const shadows = [
  { name: "shadow-button", className: "shadow-button", usage: "Raised button" },
  { name: "shadow-card", className: "shadow-card", usage: "Card, tray" },
  { name: "shadow-field", className: "shadow-field", usage: "Inset field" },
  { name: "shadow-tile", className: "shadow-tile", usage: "Icon tile" },
  { name: "shadow-menu", className: "shadow-menu", usage: "Menu, popover" },
  { name: "shadow-modal", className: "shadow-modal", usage: "Dialog" },
];
