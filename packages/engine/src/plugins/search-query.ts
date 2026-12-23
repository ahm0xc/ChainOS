// A search is wrapped in parentheses before other conditions are added to it, so one that closes
// them early or leaves a quote open could cancel those conditions.
export function isEnclosedQuery(query: string) {
  let depth = 0;
  let quote: string | null = null;
  let previous = "";
  for (let index = 0; index < query.length; index++) {
    const character = query[index]!;
    if (character === "\\") {
      index++;
      if (index === query.length) return false;
    } else if (quote) {
      if (character === quote) quote = null;
    } else if ((character === "'" || character === '"') && /^$|[\s(:=<>]/.test(previous)) {
      quote = character;
    } else if (character === "(") {
      depth++;
    } else if (character === ")") {
      depth--;
      if (depth < 0) return false;
    }
    previous = character;
  }
  return depth === 0 && quote === null;
}
