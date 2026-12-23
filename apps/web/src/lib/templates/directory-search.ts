type Searchable = {
  name: string;
  summary: string;
  creatorName: string;
  plugins: string[];
  category: string | null;
};

export function directorySearchTermsOf(query?: string) {
  return (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

export function directoryHaystackOf(item: Searchable) {
  return [item.name, item.summary, item.creatorName, ...item.plugins].join("\n").toLowerCase();
}

export function matchesDirectoryTerms(haystack: string, terms: string[]) {
  return terms.every((term) => haystack.includes(term));
}

export function matchesDirectorySearch(
  item: Searchable,
  input: { category?: string; query?: string },
) {
  if (input.category && item.category !== input.category) return false;
  const terms = directorySearchTermsOf(input.query);
  if (terms.length === 0) return true;
  return matchesDirectoryTerms(directoryHaystackOf(item), terms);
}

export function pluginIdsOf(requirements: { plugins: { plugin: string }[] }) {
  return [...new Set(requirements.plugins.map((item) => item.plugin))];
}
