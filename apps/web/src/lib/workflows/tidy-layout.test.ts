import { describe, expect, test } from "bun:test";

import { isEnclosed, isInside, overlaps } from "./annotations";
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
    expect(layout.sections.size).toBe(3);
    const frame = (id: string) => layout.sections.get(id)!;
    expect(isEnclosed(frame("mail"), frame("auth"))).toBe(true);
    expect(overlaps(frame("auth"), frame("rejected"))).toBe(false);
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

  test("a nested section stays inside a parent that also holds its own nodes", () => {
    const input = {
      nodes: [node("a", 0, 0), node("b", 300, 0)],
      links: [link("a", "b")],
      sections: [
        { id: "auth", x: -20, y: -100, width: 600, height: 250 },
        { id: "retry", x: 280, y: -52, width: 264, height: 130 },
      ],
      notes: [],
    };
    const layout = tidyLayout(input);
    const auth = layout.sections.get("auth")!;
    const retry = layout.sections.get("retry")!;
    expect(isEnclosed(retry, auth)).toBe(true);
    expect(isEnclosed(placed(input.nodes[0]!, layout.nodes.get("a")), auth)).toBe(true);
    expect(isEnclosed(placed(input.nodes[1]!, layout.nodes.get("b")), retry)).toBe(true);
  });

  test("a section around steps that are not next to each other keeps the run order", () => {
    const chain = [
      node("n1", 0, 0),
      node("n2", 280, 300),
      node("n3", 560, 0),
      node("n4", 840, 300),
    ];
    const layout = tidyLayout({
      nodes: chain,
      links: [link("n1", "n2"), link("n2", "n3"), link("n3", "n4")],
      sections: [{ id: "s", x: -20, y: -52, width: 820, height: 130 }],
      notes: [],
    });
    const frame = layout.sections.get("s")!;
    const x = (id: string) => layout.nodes.get(id)!.x;
    expect(x("n2")).toBeGreaterThanOrEqual(frame.x + frame.width);
    expect(x("n4")).toBeGreaterThanOrEqual(frame.x + frame.width);
    expect(isInside(placed(chain[0]!, layout.nodes.get("n1")), frame)).toBe(true);
    expect(isInside(placed(chain[2]!, layout.nodes.get("n3")), frame)).toBe(true);
  });

  test("a loop in the graph still lays the nodes out left to right", () => {
    const layout = tidyLayout({
      nodes: [node("a", 0, 0), node("b", 280, 0), node("c", 560, 0)],
      links: [link("a", "b"), link("b", "c"), link("c", "a")],
      sections: [],
      notes: [],
    });
    const x = (id: string) => layout.nodes.get(id)!.x;
    expect(x("a")).toBeLessThan(x("b"));
    expect(x("b")).toBeLessThan(x("c"));
  });

  test("an empty section over a populated one keeps its size instead of wrapping it", () => {
    const input = {
      nodes: [node("p", 0, 0), node("q", 600, 0)],
      links: [link("p", "q")],
      sections: [
        { id: "large", x: -20, y: -52, width: 900, height: 200 },
        { id: "empty", x: 300, y: -20, width: 150, height: 100 },
      ],
      notes: [],
    };
    const layout = tidyLayout(input);
    const large = layout.sections.get("large")!;
    const empty = layout.sections.get("empty")!;
    expect(empty.width).toBe(150);
    expect(empty.height).toBe(100);
    expect(isEnclosed(empty, large)).toBe(true);
    for (const item of input.nodes) {
      const rect = placed(item, layout.nodes.get(item.id));
      expect(isEnclosed(rect, large)).toBe(true);
      expect(overlaps(rect, empty)).toBe(false);
    }
  });

  test("an empty section moves with the layout and keeps its notes in place", () => {
    const input = {
      nodes: [node("a", 0, 0), node("b", 280, 0)],
      links: [link("a", "b")],
      sections: [
        { id: "steps", x: -20, y: -52, width: 540, height: 130 },
        { id: "later", x: 100, y: 50, width: 300, height: 200 },
      ],
      notes: [{ id: "todo", x: 120, y: 120, width: 240, height: 72 }],
    };
    const layout = tidyLayout(input);
    const steps = layout.sections.get("steps")!;
    const later = layout.sections.get("later")!;
    expect(later.width).toBe(300);
    expect(later.height).toBe(200);
    expect(overlaps(steps, later)).toBe(false);
    const todo = layout.notes.get("todo")!;
    expect(todo).toEqual({ x: later.x + 20, y: later.y + 70 });
    for (const item of input.nodes) {
      expect(isInside(placed(item, layout.nodes.get(item.id)), later)).toBe(false);
    }
  });

  test("every node stays in its sections and frames either nest or keep apart", () => {
    const fixtures = [
      { nodes, links, sections, notes: [] },
      {
        nodes: [node("a", 0, 0), node("b", 300, 0), node("c", 300, 200), node("d", 900, 0)],
        links: [link("a", "b"), link("a", "c"), link("b", "d"), link("c", "d")],
        sections: [
          { id: "outer", x: -20, y: -100, width: 600, height: 400 },
          { id: "inner", x: 280, y: -52, width: 264, height: 130 },
          { id: "lower", x: 280, y: 148, width: 264, height: 130 },
          { id: "spare", x: 400, y: -80, width: 140, height: 90 },
          { id: "away", x: 880, y: -52, width: 264, height: 130 },
          { id: "placeholder", x: 0, y: 500, width: 480, height: 280 },
        ],
        notes: [
          { id: "n1", x: 0, y: -260, width: 240, height: 120 },
          { id: "n2", x: 20, y: 600, width: 240, height: 72 },
        ],
      },
    ];
    for (const input of fixtures) {
      const layout = tidyLayout(input);
      for (const item of input.nodes) {
        const moved = placed(item, layout.nodes.get(item.id));
        for (const section of input.sections) {
          if (!isInside(item, section)) continue;
          expect(isInside(moved, layout.sections.get(section.id)!)).toBe(true);
        }
      }
      const frames = [...layout.sections.values()];
      expect(frames).toHaveLength(input.sections.length);
      for (const [index, frame] of frames.entries()) {
        for (const other of frames.slice(index + 1)) {
          const nested = isEnclosed(frame, other) || isEnclosed(other, frame);
          expect(nested || !overlaps(frame, other)).toBe(true);
        }
      }
      for (const note of input.notes) expect(layout.notes.has(note.id)).toBe(true);
      for (const position of [...layout.nodes.values(), ...layout.notes.values()]) {
        expect(Number.isInteger(position.x) && Number.isInteger(position.y)).toBe(true);
      }
    }
  });
});
