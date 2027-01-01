import type { MascotMood } from "./components/chainos-mascot-moods.ts";
import { docsHref } from "./lib/utils.ts";

export const links = {
  mainAction: { label: "Get started for free", href: "https://app.chainos.run" },
  navAction: { label: "Get started", href: "https://app.chainos.run" },
  selfHostAction: { label: "Self-host", href: docsHref("/self-hosted/overview/") },
  signIn: { label: "Sign in", href: "https://app.chainos.run" },
  github: { label: "See the code on GitHub", href: "https://github.com/ahm0xc/ChainOS" },
  discord: { label: "Join the Discord", href: "https://discord.gg/UdydDa7Dm4" },
  starAction: { label: "Star on Github", href: "https://github.com/ahm0xc/ChainOS" },
  choosePlan: { href: "https://app.chainos.run/paywall" },
};

export type NavMenuItem = { id: string; label: string; body: string; href: string };

export type NavMenu = {
  id: string;
  label: string;
  items: NavMenuItem[];
  links: { id: "github" | "discord"; label: string; href: string }[];
};

export const navMenus: NavMenu[] = [
  {
    id: "product",
    label: "Product",
    items: [
      {
        id: "editor",
        label: "Editor",
        body: "Triggers, logic and code on a canvas",
        href: "/#editor",
      },
      {
        id: "agents",
        label: "Agents",
        body: "Coding agents build it over MCP",
        href: "/#agents",
      },
      {
        id: "plugins",
        label: "Plugins",
        body: "Nodes for the services you use",
        href: "/#plugins",
      },
      {
        id: "runs",
        label: "Runs",
        body: "What every run did, step by step",
        href: "/#runs",
      },
      {
        id: "templates",
        label: "Templates",
        body: "Ready-made workflows to start from",
        href: "/templates",
      },
      {
        id: "self-host",
        label: "Self-hosting",
        body: "One container and a SQLite file",
        href: "/#self-host",
      },
    ],
    links: [],
  },
  {
    id: "resources",
    label: "Resources",
    items: [
      {
        id: "compare",
        label: "Compare",
        body: "ChainOS, n8n and Zapier side by side",
        href: "/compare",
      },
      {
        id: "changelog",
        label: "Changelog",
        body: "Every release, newest first",
        href: "/changelog",
      },
      {
        id: "self-host-guide",
        label: "Self-host guide",
        body: "Docker, Linux, Railway and Render",
        href: docsHref("/self-hosted/overview/"),
      },
      {
        id: "questions",
        label: "Questions",
        body: "Answers before you run ChainOS",
        href: "/#questions",
      },
    ],
    links: [
      { id: "github", label: "GitHub", href: links.github.href },
      { id: "discord", label: "Discord", href: links.discord.href },
    ],
  },
];

export const navLinks = [
  { label: "Pricing", href: "/pricing" },
  { label: "Docs", href: docsHref("/guides/getting-started/introduction/") },
];

type HeroStep = {
  id: string;
  title: string;
  icon: string;
  output: string;
  took: string;
  work: number;
  mood: MascotMood;
};

export const hero = {
  star: { label: "Star ChainOS on GitHub", href: "https://github.com/ahm0xc/ChainOS" },
  title: "Open-source workflow automation",
  lead: "A lightweight n8n alternative you run on your own server. Build workflows on a canvas, or let your coding agent build them over MCP.",
  demo: {
    project: "Personal",
    workflow: "Weekly revenue digest",
    duration: "2.4 s",
    pages: ["Overview", "Projects", "Workflows", "Runs", "Secrets", "Plugins"],
    currentPage: "Workflows",
    steps: [
      {
        id: "every_monday",
        title: "Schedule Trigger",
        icon: "",
        output: "0 9 * * 1",
        took: "3 ms",
        work: 380,
        mood: "idle",
      },
      {
        id: "list_customers",
        title: "List Customers",
        icon: "/plugin-icons/revenuecat.svg",
        output: "returned 148 items",
        took: "418 ms",
        work: 1100,
        mood: "searching",
      },
      {
        id: "write_digest",
        title: "Chat Completion",
        icon: "/plugin-icons/openrouter-light.svg",
        output: "1 message",
        took: "1.6 s",
        work: 1600,
        mood: "thinking",
      },
      {
        id: "email_digest",
        title: "Send Email",
        icon: "/plugin-icons/gmail.svg",
        output: "sent",
        took: "352 ms",
        work: 1200,
        mood: "working",
      },
      {
        id: "post_digest",
        title: "Send Message",
        icon: "/plugin-icons/discord.svg",
        output: "200 OK",
        took: "291 ms",
        work: 900,
        mood: "working",
      },
    ] satisfies HeroStep[],
  },
};

export const editor = {
  title: "A canvas for triggers, logic and code.",
  lead: "Start a workflow from the Run button, a webhook or a schedule. Branch with If and Switch, repeat with Loop, pause with Wait, and call any API with HTTP Request.",
  demo: {
    project: "Personal",
    workflow: "Clerk New User to Discord",
    duration: "706 ms",
    steps: [
      {
        id: "clerk_event",
        title: "Clerk Event",
        icon: "/plugin-icons/clerk.svg",
        output: "user.created",
        took: "12 ms",
        work: 450,
      },
      {
        id: "format_signup",
        title: "Code",
        icon: "",
        output: "returned 1 item",
        took: "41 ms",
        work: 550,
      },
      {
        id: "discord_notify",
        title: "Send Webhook Message",
        icon: "/plugin-icons/discord.svg",
        output: "204 No Content",
        took: "653 ms",
        work: 800,
      },
    ],
  },
  points: [
    {
      title: "Three triggers",
      body: "Manual, Webhook and Schedule. A schedule takes a plain interval or a cron expression with a time zone.",
    },
    {
      title: "JavaScript in a sandbox",
      body: "The Code node runs your JavaScript inside QuickJS, apart from the server process.",
    },
    {
      title: "Workflows that call workflows",
      body: "Run Workflow starts another workflow as a step, and Respond to Webhook sends the reply.",
    },
  ],
};

export const agents = {
  title: "Your coding agent builds the workflow.",
  lead: "ChainOS runs an MCP server. Claude Code, Codex, opencode, Cursor or any MCP client can build, publish and run workflows in your account.",
  demo: {
    clients: [
      {
        id: "claude-code",
        label: "Claude Code",
        icon: "/agent-icons/claude-ai.svg",
        invert: false,
        snippet: "claude mcp add --transport http chainos http://localhost:5690/mcp",
        hint: "Run this, then use /mcp in Claude Code to sign in.",
      },
      {
        id: "codex",
        label: "Codex",
        icon: "/agent-icons/codex.svg",
        invert: false,
        snippet: "codex mcp add chainos --url http://localhost:5690/mcp",
        hint: "Run this, then codex mcp login chainos to sign in.",
      },
      {
        id: "opencode",
        label: "opencode",
        icon: "/agent-icons/opencode-dark.svg",
        invert: false,
        snippet:
          '{ "mcp": { "servers": { "chainos": { "type": "remote", "url": "http://localhost:5690/mcp" } } } }',
        hint: "Put this in opencode.json, then run opencode mcp auth chainos.",
      },
      {
        id: "cursor",
        label: "Cursor",
        icon: "/agent-icons/cursor.svg",
        invert: true,
        snippet: '{ "mcpServers": { "chainos": { "url": "http://localhost:5690/mcp" } } }',
        hint: "Put this in .cursor/mcp.json, then press Connect in Cursor settings.",
      },
    ],
    prompt: "Post every new Clerk sign-up to our Discord channel.",
    calls: [
      { tool: "create_workflow", result: "Clerk New User to Discord" },
      { tool: "validate_workflow", result: "3 nodes, no problems" },
      { tool: "publish_workflow", result: "published" },
      { tool: "run_workflow", result: "started" },
      { tool: "wait_for_run", result: "succeeded in 706 ms" },
    ],
  },
  steps: [
    {
      title: "Connect an AI app",
      body: "Run one command in your agent, then sign in to ChainOS in the browser.",
    },
    {
      title: "Choose what it may do",
      body: "Grant four permissions one by one: see your work, change your work, run workflows, manage secrets and plugins.",
    },
    {
      title: "Let it build and run",
      body: "The agent creates the workflow, validates it, publishes it and waits for the run. The run list names AI agent as the trigger.",
    },
  ],
};

export type PluginItem = { name: string; icon: string; body: string; mood: MascotMood };

export const plugins = {
  title: "Eight plugins, one node list.",
  lead: "Install a plugin in a project and its nodes appear beside the built-in ones. GitHub, Clerk and RevenueCat also start workflows from their webhooks.",
  items: [
    {
      name: "Discord",
      icon: "/plugin-icons/discord.svg",
      body: "Send messages to channels and members.",
      mood: "wave",
    },
    {
      name: "Gmail",
      icon: "/plugin-icons/gmail.svg",
      body: "Send, read, search and organize email.",
      mood: "working",
    },
    {
      name: "Google Drive",
      icon: "/plugin-icons/drive.svg",
      body: "Search, read, upload and share files.",
      mood: "waiting",
    },
    {
      name: "OpenRouter",
      icon: "/plugin-icons/openrouter-light.svg",
      body: "Run language, vision and image models.",
      mood: "thinking",
    },
    {
      name: "RevenueCat",
      icon: "/plugin-icons/revenuecat.svg",
      body: "Look up customers and grant access.",
      mood: "delighted",
    },
    {
      name: "Clerk",
      icon: "/plugin-icons/clerk.svg",
      body: "Manage users and react to sign-ups.",
      mood: "success",
    },
    {
      name: "GitHub",
      icon: "/plugin-icons/github-light.svg",
      body: "Work with issues, pull requests and releases.",
      mood: "approved",
    },
    {
      name: "YouTube",
      icon: "/plugin-icons/youtube.svg",
      body: "Search videos and read comments.",
      mood: "searching",
    },
  ] satisfies PluginItem[],
};

export const runs = {
  title: "Every run, secret and schedule on record.",
  lead: "See what ran, what started it and how long it took, without reading server logs.",
  demo: {
    runs: [
      {
        status: "Succeeded",
        workflow: "Clerk New User to Discord",
        trigger: "AI agent",
        started: "2 minutes ago",
        duration: "706 ms",
      },
      {
        status: "Succeeded",
        workflow: "Weekly revenue digest",
        trigger: "Schedule",
        started: "3 hours ago",
        duration: "2.4 s",
      },
      {
        status: "Failed",
        workflow: "Sync Drive invoices",
        trigger: "Webhook",
        started: "9 hours ago",
        duration: "318 ms",
      },
      {
        status: "Succeeded",
        workflow: "Gmail Test",
        trigger: "Manual",
        started: "20 hours ago",
        duration: "932 ms",
      },
    ],
    secrets: [
      { name: "DISCORD_WEBHOOK_URL", saved: "2 days ago" },
      { name: "CLERK_SECRET_KEY", saved: "2 days ago" },
      { name: "OPENROUTER_API_KEY", saved: "Last week" },
      { name: "REVENUECAT_API_KEY", saved: "Last week" },
    ],
  },
  cards: [
    {
      title: "Lists every run",
      body: "Status, trigger, start time and duration for each run, across all projects or inside one.",
    },
    {
      title: "Encrypts every secret",
      body: "API keys and tokens are stored with AES-256-GCM. The value is never shown again after you save it.",
    },
    {
      title: "Starts each schedule once",
      body: "A due slot is claimed in the database before it runs, so two app instances never start the same run twice.",
    },
    {
      title: "Blocks private addresses",
      body: "HTTP Request refuses private network addresses unless you set ALLOW_PRIVATE_NETWORK.",
    },
  ],
};

export const selfHost = {
  title: "One Docker container and a SQLite file.",
  lead: "Download the compose file and start it. ChainOS keeps its data in one volume, and the image runs on x86 and ARM.",
  commands: [
    {
      step: "Download",
      command:
        "curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml",
    },
    { step: "Start", command: "docker compose up -d" },
  ],
  note: "Then open http://localhost:5690 and create your account.",
};

export const questions = {
  title: "Before you run ChainOS.",
  lead: "Something we haven't covered? The code is the full answer, and it is all on GitHub.",
  items: [
    {
      question: "Which AI apps can connect?",
      answer:
        "Claude Code, Codex, opencode and Cursor have a setup command on the Connect page. Any other MCP client connects with the server URL and signs in through the browser.",
    },
    {
      question: "Can an agent read my secrets?",
      answer:
        "No. An agent with the secrets permission can add, replace and delete secrets, but a saved value can never be read back, by an agent or by you.",
    },
    {
      question: "What happens to schedules while the server is down?",
      answer:
        "When the server comes back, a workflow that missed its time runs once, not once for every missed slot.",
    },
    {
      question: "Does it run on serverless hosts?",
      answer:
        "Yes. Set SCHEDULER=external and a CRON_SECRET, then call POST /api/cron/tick once a minute from any cron service.",
    },
    {
      question: "How large can a file be between nodes?",
      answer:
        "5 MB. Files travel between nodes as base64 JSON, so video uploads are not supported yet.",
    },
  ],
};

export type BillingInterval = "month" | "year";

type PricingPlan = {
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  recommended: boolean;
  mood: MascotMood;
  action: string;
  features: { text: string; detail: string }[];
};

export const pricing = {
  title: "Free to start, free to self-host.",
  lead: "ChainOS Cloud has a free plan and three paid plans, priced by how many runs you need each month. Hosting it yourself costs nothing.",
  intervals: [
    { id: "month", label: "Monthly" },
    { id: "year", label: "Yearly" },
  ] satisfies { id: BillingInterval; label: string }[],
  yearlyNote: "2 months free on yearly",
  recommendedLabel: "Recommended",
  plans: [
    {
      name: "Free",
      monthlyPrice: 0,
      yearlyPrice: 0,
      recommended: false,
      mood: "wave",
      action: "Start for free",
      features: [
        { text: "500 runs per month", detail: "" },
        { text: "3 active workflows", detail: "" },
        { text: "1 concurrent run", detail: "" },
        { text: "Schedules every 15 minutes", detail: "" },
        { text: "3 days of run history", detail: "" },
      ],
    },
    {
      name: "Basic",
      monthlyPrice: 12,
      yearlyPrice: 120,
      recommended: true,
      mood: "approved",
      action: "Choose Basic",
      features: [
        { text: "10,000 runs per month", detail: "Then $1.50 per 1,000 runs" },
        { text: "20 active workflows", detail: "" },
        { text: "5 concurrent runs", detail: "" },
        { text: "Schedules every minute", detail: "" },
        { text: "14 days of run history", detail: "" },
      ],
    },
    {
      name: "Pro",
      monthlyPrice: 29,
      yearlyPrice: 290,
      recommended: false,
      mood: "success",
      action: "Choose Pro",
      features: [
        { text: "50,000 runs per month", detail: "Then $1 per 1,000 runs" },
        { text: "Unlimited active workflows", detail: "" },
        { text: "20 concurrent runs", detail: "" },
        { text: "Schedules every minute", detail: "" },
        { text: "30 days of run history", detail: "" },
      ],
    },
    {
      name: "Scale",
      monthlyPrice: 99,
      yearlyPrice: 990,
      recommended: false,
      mood: "delighted",
      action: "Choose Scale",
      features: [
        { text: "250,000 runs per month", detail: "Then $0.60 per 1,000 runs" },
        { text: "Unlimited active workflows", detail: "" },
        { text: "50 concurrent runs", detail: "" },
        { text: "Schedules every minute", detail: "" },
        { text: "90 days of run history", detail: "" },
      ],
    },
  ] satisfies PricingPlan[],
  perMonth: "per month",
  freeNote: "No card needed",
  monthlyNote: "Billed monthly",
  yearlyBilled: "Billed yearly at",
  selfHost: {
    title: "Self-hosted",
    price: "Free",
    body: "Run ChainOS on your own server with no limits on runs, workflows or schedules. The code is on GitHub under AGPL-3.0.",
  },
  footnote:
    "Prices are in US dollars. On paid plans, runs beyond the included amount are billed per 1,000. The Free plan stops running workflows at its limit until the next month.",
};

export const notFound = {
  code: "404",
  title: "Page not found",
  lead: "The page you are looking for does not exist or has moved.",
  action: "Back to home",
};

export const footer = {
  line: "Workflow automation in the cloud or self-hosted. A lightweight n8n alternative with an MCP server for coding agents.",
  columns: [
    {
      title: "Product",
      items: [
        { label: "Editor", href: "/#editor" },
        { label: "Agents", href: "/#agents" },
        { label: "Plugins", href: "/#plugins" },
        { label: "Templates", href: "/templates" },
        { label: "Runs", href: "/#runs" },
      ],
    },
    {
      title: "Run it",
      items: [
        { label: "ChainOS Cloud", href: "https://app.chainos.run" },
        { label: "Pricing", href: "/pricing" },
        { label: "Compare", href: "/compare" },
        { label: "Docs", href: docsHref("/guides/getting-started/introduction/") },
        { label: "Self-host", href: docsHref("/self-hosted/overview/") },
        { label: "Changelog", href: "/changelog" },
        { label: "Questions", href: "/#questions" },
        { label: "GitHub", href: "https://github.com/ahm0xc/ChainOS" },
        { label: "Discord", href: "https://discord.gg/UdydDa7Dm4" },
      ],
    },
  ],
  legal: "Product names and logos are trademarks of their owners.",
  legalLinks: [
    { label: "Privacy", href: "/privacy" },
    { label: "Terms", href: "/terms" },
  ],
};
