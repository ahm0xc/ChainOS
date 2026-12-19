import { boundsOf, isInside, sectionPadding } from "./annotations";
import type { Rect } from "./annotations";

export type Box = Rect & { id: string };
export type Link = { source: string; target: string };
type Point = { x: number; y: number };

const layerGap = 80;
const siblingGap = 48;
const componentGap = 96;
const noteGap = 16;

function byPosition(a: Box, b: Box) {
  return a.y - b.y || a.x - b.x;
}

function componentsOf(boxes: Box[], links: Link[]) {
  const root = new Map(boxes.map((box) => [box.id, box.id]));
  const find = (id: string): string => {
    const parent = root.get(id)!;
    if (parent === id) return id;
    const top = find(parent);
    root.set(id, top);
    return top;
  };
  for (const link of links) root.set(find(link.source), find(link.target));
  const groups = new Map<string, Box[]>();
  for (const box of [...boxes].sort(byPosition)) {
    const key = find(box.id);
    groups.set(key, [...(groups.get(key) ?? []), box]);
  }
  return [...groups.values()];
}

function layersOf(boxes: Box[], links: Link[]) {
  const incoming = new Map(boxes.map((box) => [box.id, 0]));
  for (const link of links) incoming.set(link.target, incoming.get(link.target)! + 1);
  const depth = new Map(boxes.map((box) => [box.id, 0]));
  const queue = boxes.filter((box) => incoming.get(box.id) === 0).map((box) => box.id);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const link of links) {
      if (link.source !== id) continue;
      depth.set(link.target, Math.max(depth.get(link.target)!, depth.get(id)! + 1));
      incoming.set(link.target, incoming.get(link.target)! - 1);
      if (incoming.get(link.target) === 0) queue.push(link.target);
    }
  }
  const layers: Box[][] = [];
  for (const box of boxes) {
    const index = depth.get(box.id)!;
    layers[index] = [...(layers[index] ?? []), box];
  }
  return layers.filter(Boolean);
}

function orderLayers(layers: Box[][], links: Link[]) {
  const rank = new Map<string, number>();
  return layers.map((layer) => {
    const weighted = layer.map((box, index) => {
      const parents = links
        .filter((link) => link.target === box.id && rank.has(link.source))
        .map((link) => rank.get(link.source)!);
      const weight =
        parents.length > 0
          ? parents.reduce((sum, value) => sum + value, 0) / parents.length
          : index;
      return { box, weight, index };
    });
    weighted.sort((a, b) => a.weight - b.weight || a.index - b.index);
    weighted.forEach(({ box }, index) => rank.set(box.id, index));
    return weighted.map(({ box }) => box);
  });
}

function layered(boxes: Box[], allLinks: Link[]) {
  const positions = new Map<string, Point>();
  const ids = new Set(boxes.map((box) => box.id));
  const links = allLinks.filter((link) => ids.has(link.source) && ids.has(link.target));
  let top = 0;
  let width = 0;

  for (const component of componentsOf(boxes, links)) {
    const layers = orderLayers(layersOf(component, links), links);
    const heights = layers.map(
      (layer) => layer.reduce((sum, box) => sum + box.height, 0) + siblingGap * (layer.length - 1),
    );
    const tallest = Math.max(...heights);
    let x = 0;
    layers.forEach((layer, index) => {
      let y = top + (tallest - heights[index]!) / 2;
      for (const box of layer) {
        positions.set(box.id, { x, y });
        y += box.height + siblingGap;
      }
      x += Math.max(...layer.map((box) => box.width)) + layerGap;
    });
    width = Math.max(width, x - layerGap);
    top += tallest + componentGap;
  }

  return { positions, width, height: Math.max(0, top - componentGap) };
}

function clearance(a: Rect, b: Rect) {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  return Math.hypot(dx, dy);
}

function nearest(to: Rect, candidates: Box[]) {
  let best: Box | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = clearance(to, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function smallestAround(box: Box, sections: Box[]) {
  return sections
    .filter((section) => section.id !== box.id && isInside(box, section))
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
}

type Slot = { box: Box; above: Box[]; below: Box[]; offset: number };

function slotOf(item: Box, attached: Box[]): Slot {
  const centre = item.y + item.height / 2;
  const sorted = [...attached].sort(byPosition);
  const above = sorted.filter((note) => note.y + note.height / 2 < centre);
  const below = sorted.filter((note) => note.y + note.height / 2 >= centre);
  const stacked = (notes: Box[]) => notes.reduce((sum, note) => sum + note.height + noteGap, 0);
  const offset = stacked(above);
  return {
    above,
    below,
    offset,
    box: {
      id: item.id,
      x: item.x,
      y: item.y,
      width: Math.max(item.width, ...attached.map((note) => note.width)),
      height: offset + item.height + stacked(below),
    },
  };
}

function placeNotes(slot: Slot, item: Rect, into: Map<string, Point>) {
  let y = item.y - slot.offset;
  for (const note of slot.above) {
    into.set(note.id, { x: item.x, y });
    y += note.height + noteGap;
  }
  y = item.y + item.height + noteGap;
  for (const note of slot.below) {
    into.set(note.id, { x: item.x, y });
    y += note.height + noteGap;
  }
}

function rounded<T extends Point>(value: T): T {
  return { ...value, x: Math.round(value.x), y: Math.round(value.y) };
}

export type TidyResult = {
  nodes: Map<string, Point>;
  notes: Map<string, Point>;
  sections: Map<string, Rect>;
};

// Each section is laid out on its own, then sections and loose nodes are laid out as blocks, so
// frames never overlap. A note stays above or below the node or section it was closest to.
export function tidyLayout(input: {
  nodes: Box[];
  links: Link[];
  sections: Box[];
  notes: Box[];
}): TidyResult {
  const result: TidyResult = { nodes: new Map(), notes: new Map(), sections: new Map() };
  const { nodes, links, sections, notes } = input;
  if (nodes.length === 0) return result;

  const sectionOfNode = new Map(nodes.map((node) => [node.id, smallestAround(node, sections)?.id]));
  const membersOf = (sectionId: string | undefined) =>
    nodes.filter((node) => sectionOfNode.get(node.id) === sectionId);

  const notesOnNode = new Map<string, Box[]>();
  const notesOnSection = new Map<string, Box[]>();
  const attach = (into: Map<string, Box[]>, id: string, note: Box) =>
    into.set(id, [...(into.get(id) ?? []), note]);
  for (const note of notes) {
    const inside = smallestAround(note, sections);
    if (inside) {
      const anchor = nearest(note, membersOf(inside.id));
      if (anchor) attach(notesOnNode, anchor.id, note);
      continue;
    }
    const anchor = nearest(note, nodes);
    if (!anchor) continue;
    const section = sectionOfNode.get(anchor.id);
    if (section) attach(notesOnSection, section, note);
    else attach(notesOnNode, anchor.id, note);
  }

  const nodeSlots = new Map(
    nodes.map((node) => [node.id, slotOf(node, notesOnNode.get(node.id) ?? [])]),
  );
  const slotBoxes = (members: Box[]) => members.map((node) => nodeSlots.get(node.id)!.box);

  const blockOf = new Map<string, string>();
  const blocks: Box[] = [];
  const insides = new Map<string, ReturnType<typeof layered>>();
  const sectionSlots = new Map<string, Slot>();
  for (const section of sections) {
    const members = membersOf(section.id);
    if (members.length === 0) continue;
    const inside = layered(slotBoxes(members), links);
    const slot = slotOf(
      {
        id: `section:${section.id}`,
        x: section.x,
        y: section.y,
        width: inside.width + sectionPadding.side * 2,
        height: inside.height + sectionPadding.top + sectionPadding.bottom,
      },
      notesOnSection.get(section.id) ?? [],
    );
    insides.set(section.id, inside);
    sectionSlots.set(section.id, slot);
    blocks.push(slot.box);
    for (const node of members) blockOf.set(node.id, slot.box.id);
  }
  for (const node of membersOf(undefined)) {
    blocks.push(nodeSlots.get(node.id)!.box);
    blockOf.set(node.id, node.id);
  }

  const seen = new Set<string>();
  const blockLinks = links.flatMap((link) => {
    const source = blockOf.get(link.source);
    const target = blockOf.get(link.target);
    const key = `${source}>${target}`;
    if (!source || !target || source === target || seen.has(key)) return [];
    seen.add(key);
    return [{ source, target }];
  });

  const outer = layered(blocks, blockLinks);
  const origin = {
    x: Math.min(...nodes.map((node) => node.x)),
    y: Math.min(...nodes.map((node) => node.y)),
  };
  const at = (id: string) => {
    const position = outer.positions.get(id)!;
    return { x: origin.x + position.x, y: origin.y + position.y };
  };

  function placeNode(node: Box, slotPosition: Point) {
    const slot = nodeSlots.get(node.id)!;
    const position = rounded({ x: slotPosition.x, y: slotPosition.y + slot.offset });
    result.nodes.set(node.id, position);
    placeNotes(slot, { ...position, width: node.width, height: node.height }, result.notes);
  }

  for (const node of membersOf(undefined)) placeNode(node, at(node.id));

  for (const section of sections) {
    const slot = sectionSlots.get(section.id);
    const inside = insides.get(section.id);
    if (!slot || !inside) continue;
    const position = at(slot.box.id);
    const frame = rounded({
      x: position.x,
      y: position.y + slot.offset,
      width: Math.round(inside.width + sectionPadding.side * 2),
      height: Math.round(inside.height + sectionPadding.top + sectionPadding.bottom),
    });
    result.sections.set(section.id, frame);
    placeNotes(slot, frame, result.notes);
    for (const node of membersOf(section.id)) {
      const local = inside.positions.get(node.id)!;
      placeNode(node, {
        x: frame.x + sectionPadding.side + local.x,
        y: frame.y + sectionPadding.top + local.y,
      });
    }
  }

  for (const section of sections) {
    if (result.sections.has(section.id)) continue;
    const inner = sections.flatMap((other) => {
      const moved = result.sections.get(other.id);
      return moved && other.id !== section.id && isInside(other, section) ? [moved] : [];
    });
    const bounds = boundsOf(inner);
    if (!bounds) continue;
    result.sections.set(section.id, {
      x: bounds.x - sectionPadding.side,
      y: bounds.y - sectionPadding.top,
      width: bounds.width + sectionPadding.side * 2,
      height: bounds.height + sectionPadding.top + sectionPadding.bottom,
    });
  }

  for (const [id, position] of result.notes) result.notes.set(id, rounded(position));
  return result;
}
