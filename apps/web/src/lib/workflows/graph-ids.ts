export function edgeIdOf(
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle?: string | null,
) {
  const id = `${source}:${sourceHandle}->${target}`;
  return targetHandle ? `${id}:${targetHandle}` : id;
}

export function uniqueKey(prefix: string, taken: ReadonlySet<string>) {
  let index = 1;
  while (taken.has(`${prefix}_${index}`)) index++;
  return `${prefix}_${index}`;
}
