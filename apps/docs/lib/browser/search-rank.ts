export interface SearchEntry {
  url: string;
  title: string;
  trail: string;
  page: string;
  group: string;
  lead: boolean;
  text: string;
}

export interface SearchResult {
  entry: SearchEntry;
  excerpt: string;
}

interface Prepared {
  entry: SearchEntry;
  title: string;
  trail: string;
  page: string;
  text: string;
}

const excerptBefore = 40;
const excerptLength = 130;

const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const wordPattern = (token: string, whole: boolean, flags = "u") =>
  new RegExp(`(?<![\\p{L}\\p{N}])${token}${whole ? "(?![\\p{L}\\p{N}])" : ""}`, flags);

export function prepareEntries(entries: SearchEntry[]): Prepared[] {
  return entries.map((entry) => ({
    entry,
    title: fold(entry.title),
    trail: fold(entry.trail),
    page: fold(entry.page),
    text: fold(entry.text),
  }));
}

function scoreField(field: string, token: string, exact: number, prefix: number) {
  if (wordPattern(token, true).test(field)) return exact;
  return wordPattern(token, false).test(field) ? prefix : 0;
}

function scoreEntry(item: Prepared, tokens: string[]) {
  let total = 0;
  for (const token of tokens) {
    const inTitle = scoreField(item.title, token, 12, 8);
    const inPage = item.entry.lead ? 0 : scoreField(item.page, token, 4, 3);
    const inTrail = scoreField(item.trail, token, 3, 2);
    const hits = item.text.match(wordPattern(token, false, "gu"))?.length ?? 0;
    const inText = hits ? 1 + Math.min(hits - 1, 4) * 0.25 : 0;
    const best = inTitle + inPage + inTrail + inText;
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

function excerptOf(item: Prepared, tokens: string[]) {
  const { text } = item.entry;
  if (item.text.length !== text.length) return "";
  const at = tokens
    .map((token) => item.text.search(wordPattern(token, false)))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  if (at === undefined) return "";
  const roughStart = Math.max(0, at - excerptBefore);
  const wordStart = roughStart === 0 ? 0 : text.indexOf(" ", roughStart) + 1;
  const start = wordStart > 0 && wordStart <= at ? wordStart : roughStart;
  const slice = text.slice(start, start + excerptLength).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + excerptLength < text.length ? "…" : ""}`;
}

export function searchEntries(prepared: Prepared[], query: string, limit: number): SearchResult[] {
  const tokens = [
    ...new Set(
      fold(query)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
    ),
  ];
  if (tokens.length === 0) return [];
  return prepared
    .map((item, order) => ({ item, order, score: scoreEntry(item, tokens) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ item }) => ({ entry: item.entry, excerpt: excerptOf(item, tokens) }));
}
