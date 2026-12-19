import { describe, expect, test } from "bun:test";

import { isInside, overlaps } from "./annotations";
import type { Rect } from "./annotations";
import { tidyLayout } from "./tidy-layout";
import type { Box } from "./tidy-layout";

const node = (id: string, x: number, y: number, height = 56): Box => ({
  id,
  x,
  y,
  width: 224,
  height,
});

const link = (source: string, target: string) => ({ source, target });

function placed(box: Box, position: { x: number; y: number } | undefined): Rect {
  return { ...box, ...position };
}

describe("tidyLayout", () => {
  const nodes = [
    node("trigger", 0, 0),
    node("check", 280, 0),
    node("branch", 560, 0, 121),
    node("email", 840, 0),
    node("reject", 840, 140),
  ];
  const links = [
    link("trigger", "check"),
    link("check", "branch"),
    link("branch", "email"),
    link("branch", "reject"),
  ];
  const sections: Box[] = [
    { id: "auth", x: 262, y: -52, width: 820, height: 200 },
    { id: "mail", x: 822, y: -52, width: 260, height: 130 },
    { id: "rejected", x: 822, y: 88, width: 260, height: 130 },
  ];

  test("sections that shared a column no longer overlap and still hold their nodes", () => {
    const layout = tidyLayout({ nodes, links, sections, notes: [] });
    const frames = [...layout.sections.values()];
    expect(frames).toHaveLength(3);
    for (const [index, frame] of frames.entries()) {
      for (const other of frames.slice(index + 1)) expect(overlaps(frame, other)).toBe(false);
    }
    const inFrame = (id: string, section: string) =>
      isInside(
        placed(
          nodes.find((item) => item.id === id)!,
          layout.nodes.get(id),
        ),
        {
          ...layout.sections.get(section)!,
        },
      );
    expect(inFrame("check", "auth")).toBe(true);
    expect(inFrame("branch", "auth")).toBe(true);
    expect(inFrame("email", "mail")).toBe(true);
    expect(inFrame("reject", "rejected")).toBe(true);
    expect(inFrame("trigger", "auth")).toBe(false);
  });

  test("a note stays above its node, and a note beside a section stays outside the frame", () => {
    const notes: Box[] = [
      { id: "about", x: 0, y: -200, width: 240, height: 160 },
      { id: "why", x: 840, y: 240, width: 240, height: 72 },
    ];
    const layout = tidyLayout({ nodes, links, sections, notes });
    const trigger = layout.nodes.get("trigger")!;
    const about = layout.notes.get("about")!;
    expect(about.x).toBe(trigger.x);
    expect(about.y + 160).toBeLessThanOrEqual(trigger.y);
    const frame = layout.sections.get("rejected")!;
    const why = placed(notes[1]!, layout.notes.get("why"));
    expect(why.y).toBeGreaterThanOrEqual(frame.y + frame.height);
    for (const other of layout.sections.values()) expect(overlaps(why, other)).toBe(false);
  });

  test("without sections the nodes run left to right in connection order", () => {
    const layout = tidyLayout({ nodes, links, sections: [], notes: [] });
    const x = (id: string) => layout.nodes.get(id)!.x;
    expect(x("trigger")).toBeLessThan(x("check"));
    expect(x("check")).toBeLessThan(x("branch"));
    expect(x("email")).toBe(x("reject"));
    expect(layout.sections.size).toBe(0);
  });
});
