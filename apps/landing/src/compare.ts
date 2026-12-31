export type CompareProduct = "chainos" | "n8n" | "zapier";

export type CompareSupport = "yes" | "partial" | "no";

export type CompareCell = { support: CompareSupport; note?: string };

export type CompareRow = { feature: string } & Record<CompareProduct, CompareCell>;

export type CompareGroup = { title: string; rows: CompareRow[] };

export const compareProducts: { id: CompareProduct; name: string }[] = [
  { id: "chainos", name: "ChainOS" },
  { id: "n8n", name: "n8n" },
  { id: "zapier", name: "Zapier" },
];

export const compare = {
  title: "ChainOS, n8n and Zapier side by side.",
  lead: "Where each one runs, what the plans include and what you can build.",
  caption: "Comparison of ChainOS, n8n and Zapier",
  featureLabel: "Feature",
  legend: [
    { support: "yes", label: "Included" },
    { support: "partial", label: "Limited, or only on some plans" },
    { support: "no", label: "Not included" },
  ] satisfies { support: CompareSupport; label: string }[],
  groups: [
    {
      title: "Hosting",
      rows: [
        {
          feature: "Open source",
          chainos: { support: "yes", note: "AGPL-3.0" },
          n8n: { support: "partial", note: "Fair-code license" },
          zapier: { support: "no" },
        },
        {
          feature: "Hosted for you",
          chainos: { support: "yes" },
          n8n: { support: "yes" },
          zapier: { support: "yes" },
        },
        {
          feature: "Free to self-host",
          chainos: { support: "yes" },
          n8n: { support: "yes", note: "Community edition" },
          zapier: { support: "no" },
        },
        {
          feature: "Every feature free when self-hosted",
          chainos: { support: "yes" },
          n8n: { support: "partial", note: "Some need a paid plan" },
          zapier: { support: "no" },
        },
        {
          feature: "S3 file storage when self-hosted",
          chainos: { support: "yes" },
          n8n: { support: "partial", note: "Business and Enterprise" },
          zapier: { support: "no" },
        },
      ],
    },
    {
      title: "Hosted plans",
      rows: [
        {
          feature: "Free plan",
          chainos: { support: "yes", note: "500 runs a month" },
          n8n: { support: "no", note: "14-day trial" },
          zapier: { support: "yes", note: "100 tasks a month" },
        },
        {
          feature: "Multi-step workflows on the free plan",
          chainos: { support: "yes" },
          n8n: { support: "no" },
          zapier: { support: "no", note: "One action per Zap" },
        },
        {
          feature: "Webhook triggers on the free plan",
          chainos: { support: "yes" },
          n8n: { support: "no" },
          zapier: { support: "no" },
        },
        {
          feature: "10,000 runs on the first paid plan",
          chainos: { support: "yes", note: "$10 a month" },
          n8n: { support: "no", note: "2,500 for €20 a month" },
          zapier: { support: "no", note: "750 tasks for $19.99 a month" },
        },
        {
          feature: "Unlimited steps in a run",
          chainos: { support: "yes" },
          n8n: { support: "yes" },
          zapier: { support: "partial", note: "App actions use up tasks" },
        },
      ],
    },
    {
      title: "Building and running",
      rows: [
        {
          feature: "Coding agents build workflows over MCP",
          chainos: { support: "yes" },
          n8n: { support: "yes" },
          zapier: { support: "yes", note: "In beta" },
        },
        {
          feature: "Built-in webhook signature checks",
          chainos: { support: "yes", note: "HMAC" },
          n8n: { support: "no" },
          zapier: { support: "no" },
        },
        {
          feature: "Adjustable retries for each step",
          chainos: { support: "yes", note: "Up to 10 tries, with backoff" },
          n8n: { support: "partial", note: "Up to 5 tries" },
          zapier: { support: "partial", note: "Only in Zaps written in code" },
        },
        {
          feature: "Code steps",
          chainos: { support: "yes", note: "JavaScript" },
          n8n: { support: "yes", note: "JavaScript and Python" },
          zapier: { support: "yes", note: "JavaScript and Python" },
        },
        {
          feature: "Ready-made integrations",
          chainos: { support: "partial", note: "48 plugins" },
          n8n: { support: "yes", note: "3,400+ listed" },
          zapier: { support: "yes", note: "10,000+ apps" },
        },
      ],
    },
    {
      title: "Teams",
      rows: [
        {
          feature: "Shared projects",
          chainos: { support: "no" },
          n8n: { support: "partial", note: "Paid plans only" },
          zapier: { support: "partial", note: "Team and Enterprise" },
        },
        {
          feature: "Single sign-on",
          chainos: { support: "no" },
          n8n: { support: "partial", note: "Business and Enterprise" },
          zapier: { support: "partial", note: "Team and Enterprise" },
        },
      ],
    },
  ] satisfies CompareGroup[] as CompareGroup[],
  footnote:
    "Checked on December 31, 2026 against each product's public pricing pages and docs. Prices are for yearly billing. Plans change, so check before you decide:",
  sources: [
    { label: "ChainOS pricing", href: "/pricing" },
    { label: "n8n pricing", href: "https://n8n.io/pricing/" },
    { label: "Zapier pricing", href: "https://zapier.com/pricing" },
  ],
};
