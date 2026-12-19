import { boundsOf, isEnclosed, isInside, sectionPadding } from "./annotations";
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

function runOrder(ids: string[], links: Link[]) {
  const priority = new Map(ids.map((id, index) => [id, index]));
  const next = new Map(ids.map((id) => [id, [] as string[]]));
  for (const link of links) {
    if (priority.has(link.target)) next.get(link.source)?.push(link.target);
  }
  for (const targets of next.values()) {
    targets.sort((a, b) => priority.get(a)! - priority.get(b)!);
  }
  const visited = new Set<string>();
  const finished: string[] = [];
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const target of next.get(id)!) visit(target);
    finished.push(id);
  };
  for (const id of ids) visit(id);
  return finished.reverse();
}

type Rank = (id: string) => number;

function depthsOf(boxes: Box[], links: Link[], rank: Rank) {
  const sorted = [...boxes].sort((a, b) => rank(a.id) - rank(b.id) || byPosition(a, b));
  const order = runOrder(
    sorted.map((box) => box.id),
    links,
  );
  const index = new Map(order.map((id, position) => [id, position]));
  const forward = links.filter(
    (link) =>
      index.has(link.source) &&
      index.has(link.target) &&
      index.get(link.source)! < index.get(link.target)!,
  );
  const depth = new Map(order.map((id) => [id, 0]));
  for (const id of order) {
    for (const link of forward) {
      if (link.source !== id) continue;
      depth.set(link.target, Math.max(depth.get(link.target)!, depth.get(id)! + 1));
    }
  }
  return depth;
}

function layersOf(boxes: Box[], links: Link[], rank: Rank) {
  const depth = depthsOf(boxes, links, rank);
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

function layered(boxes: Box[], allLinks: Link[], rank: Rank) {
  const positions = new Map<string, Point>();
  const ids = new Set(boxes.map((box) => box.id));
  const links = allLinks.filter((link) => ids.has(link.source) && ids.has(link.target));
  let top = 0;
  let width = 0;

  for (const component of componentsOf(boxes, links)) {
    const layers = orderLayers(layersOf(component, links, rank), links);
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

const areaOf = (rect: Rect) => rect.width * rect.height;

function smallestAround(box: Box, sections: Box[]) {
  return sections
    .filter((section) => section.id !== box.id && isInside(box, section))
    .sort((a, b) => areaOf(a) - areaOf(b))[0];
}

function parentSection(section: Box, sections: Box[]) {
  const index = sections.indexOf(section);
  return sections
    .filter(
      (other, otherIndex) =>
        other !== section &&
        isEnclosed(section, other) &&
        (areaOf(other) > areaOf(section) || otherIndex < index),
    )
    .sort((a, b) => areaOf(a) - areaOf(b))[0];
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

// Sections form a tree by full containment. Each section is laid out from its direct nodes and
// child sections as blocks, and its frame wraps that layout, so sibling frames never overlap and
// nested sections stay nested. Empty sections keep their size. A note stays above or below the
// node or section it was closest to, and notes in an empty section keep their place in its frame.
export function tidyLayout(input: {
  nodes: Box[];
  links: Link[];
  sections: Box[];
  notes: Box[];
}): TidyResult {
  const result: TidyResult = { nodes: new Map(), notes: new Map(), sections: new Map() };
  const { nodes, links, sections, notes } = input;

  const nodeSet = new Set(nodes);
  const parentOfNode = new Map(nodes.map((node) => [node.id, smallestAround(node, sections)?.id]));
  const parentOfSection = new Map(
    sections.map((section) => [section.id, parentSection(section, sections)?.id]),
  );
  const childNodes = (container: string | undefined) =>
    nodes.filter((node) => parentOfNode.get(node.id) === container);
  const childSections = (container: string | undefined) =>
    sections.filter((section) => parentOfSection.get(section.id) === container);
  const blockId = (section: string) => `section:${section}`;
  const nodesWithin = (section: Box): Box[] => [
    ...childNodes(section.id),
    ...childSections(section.id).flatMap(nodesWithin),
  ];

  const notesOnNode = new Map<string, Box[]>();
  const notesOnSection = new Map<string, Box[]>();
  const notesFixedIn = new Map<string, Box[]>();
  const attach = (into: Map<string, Box[]>, id: string, note: Box) =>
    into.set(id, [...(into.get(id) ?? []), note]);
  for (const note of notes) {
    const container = smallestAround(note, sections);
    const owners = new Map<Box, Box>();
    for (const node of childNodes(container?.id)) owners.set(node, node);
    for (const section of childSections(container?.id)) {
      const inner = nodesWithin(section);
      for (const rect of inner.length > 0 ? inner : [section]) owners.set(rect, section);
    }
    const closest = nearest(note, [...owners.keys()]);
    const anchor = closest && owners.get(closest);
    if (anchor) attach(nodeSet.has(anchor) ? notesOnNode : notesOnSection, anchor.id, note);
    else if (container) attach(notesFixedIn, container.id, note);
    else result.notes.set(note.id, { x: note.x, y: note.y });
  }

  const nodeDepth = depthsOf(nodes, links, () => 0);
  const rankOfBlock = new Map<string, number>();
  for (const node of nodes) {
    const depth = nodeDepth.get(node.id)!;
    rankOfBlock.set(node.id, depth);
    let section = parentOfNode.get(node.id);
    while (section !== undefined) {
      const id = blockId(section);
      rankOfBlock.set(id, Math.min(rankOfBlock.get(id) ?? depth, depth));
      section = parentOfSection.get(section);
    }
  }
  const rank: Rank = (id) => rankOfBlock.get(id) ?? Number.MAX_SAFE_INTEGER;

  function blockIn(container: string | undefined, nodeId: string) {
    let section = parentOfNode.get(nodeId);
    if (section === container) return nodeId;
    while (section !== undefined) {
      const parent = parentOfSection.get(section);
      if (parent === container) return blockId(section);
      section = parent;
    }
    return undefined;
  }

  function linksIn(container: string | undefined) {
    const seen = new Set<string>();
    return links.flatMap((link) => {
      const source = blockIn(container, link.source);
      const target = blockIn(container, link.target);
      const key = `${source}>${target}`;
      if (!source || !target || source === target || seen.has(key)) return [];
      seen.add(key);
      return [{ source, target }];
    });
  }

  const nodeSlots = new Map(
    nodes.map((node) => [node.id, slotOf(node, notesOnNode.get(node.id) ?? [])]),
  );
  const insides = new Map<string, ReturnType<typeof layered>>();
  const frameSizes = new Map<string, { width: number; height: number }>();
  const sectionSlots = new Map<string, Slot>();

  function blocksOf(container: string | undefined): Box[] {
    return [
      ...childNodes(container).map((node) => nodeSlots.get(node.id)!.box),
      ...childSections(container).map((section) => sectionSlotOf(section).box),
    ];
  }

  function sectionSlotOf(section: Box) {
    const known = sectionSlots.get(section.id);
    if (known) return known;
    const blocks = blocksOf(section.id);
    let size = { width: section.width, height: section.height };
    if (blocks.length > 0) {
      const inside = layered(blocks, linksIn(section.id), rank);
      insides.set(section.id, inside);
      size = {
        width: Math.round(inside.width + sectionPadding.side * 2),
        height: Math.round(inside.height + sectionPadding.top + sectionPadding.bottom),
      };
    }
    frameSizes.set(section.id, size);
    const slot = slotOf(
      { id: blockId(section.id), x: section.x, y: section.y, ...size },
      notesOnSection.get(section.id) ?? [],
    );
    sectionSlots.set(section.id, slot);
    return slot;
  }

  function placeNode(node: Box, slotPosition: Point) {
    const slot = nodeSlots.get(node.id)!;
    const position = rounded({ x: slotPosition.x, y: slotPosition.y + slot.offset });
    result.nodes.set(node.id, position);
    placeNotes(slot, { ...position, width: node.width, height: node.height }, result.notes);
  }

  function place(container: string | undefined, layout: ReturnType<typeof layered>, base: Point) {
    const at = (id: string) => {
      const position = layout.positions.get(id)!;
      return { x: base.x + position.x, y: base.y + position.y };
    };
    for (const node of childNodes(container)) placeNode(node, at(node.id));
    for (const section of childSections(container)) {
      const slot = sectionSlots.get(section.id)!;
      const position = at(slot.box.id);
      const frame = rounded({
        x: position.x,
        y: position.y + slot.offset,
        ...frameSizes.get(section.id)!,
      });
      result.sections.set(section.id, frame);
      placeNotes(slot, frame, result.notes);
      const inside = insides.get(section.id);
      if (inside) {
        place(section.id, inside, {
          x: frame.x + sectionPadding.side,
          y: frame.y + sectionPadding.top,
        });
      }
      for (const note of notesFixedIn.get(section.id) ?? []) {
        result.notes.set(note.id, {
          x: frame.x + note.x - section.x,
          y: frame.y + note.y - section.y,
        });
      }
    }
  }

  const origin = boundsOf(nodes) ?? boundsOf(sections) ?? { x: 0, y: 0 };
  place(undefined, layered(blocksOf(undefined), linksIn(undefined), rank), origin);

  for (const [id, position] of result.notes) result.notes.set(id, rounded(position));
  return result;
}
