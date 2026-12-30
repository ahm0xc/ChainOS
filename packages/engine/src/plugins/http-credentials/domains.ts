const maxDomains = 20;
const exactPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

function hostOf(entry: string) {
  const text = entry.trim().toLowerCase();
  if (!text.includes("://")) return text.replace(/\.$/, "");
  try {
    return new URL(text).hostname.replace(/\.$/, "");
  } catch {
    return text;
  }
}

function entriesOf(value: string | undefined) {
  return (value ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(hostOf);
}

function isValid(domain: string) {
  if (!domain.startsWith("*.")) return exactPattern.test(domain);
  const rest = domain.slice(2);
  return exactPattern.test(rest) && rest.includes(".");
}

export function allowedDomainsOf(value: string | undefined) {
  return [...new Set(entriesOf(value).filter(isValid))];
}

export function allowedDomainsIssue(value: string | undefined) {
  const entries = entriesOf(value);
  if (entries.length === 0) {
    return "Enter the domains this credential may be sent to, such as api.example.com.";
  }
  if (entries.length > maxDomains) return `Enter at most ${maxDomains} allowed domains.`;
  const bad = entries.find((entry) => !isValid(entry));
  if (!bad) return null;
  if (bad === "*" || bad.startsWith("*.")) {
    return `${bad} is too wide. Name the domain, such as api.example.com or *.example.com.`;
  }
  return `${bad} is not a domain. Write it like api.example.com or *.example.com.`;
}
