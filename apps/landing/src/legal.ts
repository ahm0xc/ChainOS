export type LegalBlock = string | string[];

export type LegalSection = {
  id: string;
  title: string;
  blocks: LegalBlock[];
};

export type LegalDocument = {
  title: string;
  lead: string;
  updated: string;
  sections: LegalSection[];
};

export const legal = {
  updatedLabel: "Last updated",
  contentsLabel: "On this page",
};

const operator = "Saif Ahmed";
const country = "Bangladesh";
const email = "support@chainos.run";
const emailLink = `[${email}](mailto:${email})`;
const cloudLink = "[app.chainos.run](https://app.chainos.run)";
const repoLink = "[GitHub](https://github.com/ahm0xc/ChainOS)";
const licenseLink =
  "[GNU Affero General Public License v3.0](https://github.com/ahm0xc/ChainOS/blob/main/LICENSE)";

export const privacy: LegalDocument = {
  title: "Privacy Policy",
  lead: "What ChainOS collects when you visit this website or use ChainOS Cloud, why, and what you can do about it.",
  updated: "2026-12-18",
  sections: [
    {
      id: "who-we-are",
      title: "Who we are",
      blocks: [
        `ChainOS is built and operated by ${operator}, an individual developer based in ${country}. "ChainOS", "we" and "us" in this policy mean ${operator}. For anything about your data, write to ${emailLink}.`,
      ],
    },
    {
      id: "scope",
      title: "What this policy covers",
      blocks: [
        `This policy covers the website at chainos.run, the documentation at docs.chainos.run, and ChainOS Cloud, the hosted service at ${cloudLink}.`,
        "It does not cover a copy of ChainOS that you or someone else self-hosts. A self-hosted instance stores its data on its own server and sends none of it to us. Whoever runs that instance decides how its data is handled. The only outside request a self-hosted instance makes on its own is an anonymous check for the latest release on GitHub, which can be turned off with `UPDATE_CHECK=false`.",
      ],
    },
    {
      id: "what-we-collect",
      title: "What we collect",
      blocks: [
        "On the website and docs:",
        [
          "Page views and a few button clicks, counted with Umami. Umami sets no cookies, does not build a profile of you and does not follow you across other sites. It sees the page, the referrer, and your browser, device type and country.",
          "Fonts are loaded from Google Fonts, so your browser makes a request to Google when a page loads.",
        ],
        "On ChainOS Cloud:",
        [
          "Account details: your name, email address, a hashed password if you set one, and your profile picture if you sign in with Google or GitHub.",
          "Session details: the IP address and browser of each signed-in session, so you can see and end your sessions.",
          "Your content: projects, workflows, their versions, run history with the data each step received and returned, stored files, and key-value storage.",
          "Secrets and plugin credentials, such as API keys and OAuth tokens. These are encrypted before they are stored, and a saved secret is never shown again.",
          "Service logs: requests, errors and run timings that we need to keep the service working and to stop abuse.",
          "Billing details if you buy a paid plan: your plan, invoices and payment status. Card details go straight to the payment processor. We never see or store a full card number.",
          "Messages you send us by email or on Discord.",
        ],
      ],
    },
    {
      id: "how-we-use-it",
      title: "How we use it",
      blocks: [
        [
          "To run the service: sign you in, run your workflows, and call the apps you connected in the way your workflows tell us to.",
          "To send account emails, such as sign-in codes, password resets and important notices about the service.",
          "To bill paid plans.",
          "To keep the service secure, find bugs and stop abuse.",
          "To understand which pages of the website are useful.",
        ],
        "We do not sell your data, show ads, or use your workflows, run data or connected-account data to train AI models.",
      ],
    },
    {
      id: "google-user-data",
      title: "Google user data",
      blocks: [
        "If you sign in with Google, we receive your name, email address and profile picture, and use them only to create and identify your account.",
        "If you connect a Google plugin such as Gmail, Google Drive, Google Sheets, Google Calendar, Google Forms or YouTube, you choose how. You can use the ChainOS Google app, or bring your own Google OAuth client. Either way, ChainOS reads or changes your Google data only when a workflow you built asks for it, and only within the permissions you granted on Google's consent screen.",
        "ChainOS's use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. In particular:",
        [
          "We use Google user data only to provide the features you see in ChainOS.",
          "We do not transfer it to anyone, except where your own workflow sends it somewhere, where the law requires it, or as part of a sale of the service with the same protections.",
          "We do not use it for advertising.",
          "We do not use it to develop, improve or train AI or machine-learning models.",
          "No person reads it, unless you ask us to for support, it is needed for security or to follow the law.",
        ],
        "You can disconnect a Google account in ChainOS at any time, and remove access in your [Google Account permissions](https://myaccount.google.com/permissions).",
      ],
    },
    {
      id: "who-we-share-it-with",
      title: "Who we share it with",
      blocks: [
        "We share data only with the companies that help us run ChainOS, and only what each one needs:",
        [
          "Our hosting provider, which runs the ChainOS Cloud servers.",
          "Turso, which hosts the database.",
          "Resend, which delivers account emails.",
          "Umami, which counts website visits.",
          "Our payment processor, which is named at checkout and handles payments for paid plans.",
          "Google and GitHub, when you choose to sign in with them.",
        ],
        "When a workflow calls another app, such as Discord, Notion or an AI model through OpenRouter, the data in that step goes to that app because you told the workflow to send it. That app's own privacy policy then applies.",
        "We may also disclose data when the law requires it, or to protect the service and its users from fraud and abuse.",
      ],
    },
    {
      id: "cookies",
      title: "Cookies",
      blocks: [
        "The website and docs set no cookies. ChainOS Cloud uses only the cookies it needs to keep you signed in. There are no advertising or cross-site tracking cookies.",
      ],
    },
    {
      id: "retention",
      title: "How long we keep it",
      blocks: [
        [
          "Account details and your content stay until you delete them or delete your account.",
          "Run history is trimmed over time, according to the limits of your plan and your settings.",
          "After you delete your account, we remove your data from the live service within 30 days. Backups expire within a further 30 days.",
          "Service logs are kept for up to 90 days.",
          "Billing records are kept for as long as tax law requires.",
        ],
      ],
    },
    {
      id: "security",
      title: "Security",
      blocks: [
        "Connections to ChainOS use HTTPS. Passwords are hashed, and secrets and plugin credentials are encrypted before they are stored. No service is perfectly secure, so if we learn of a breach that affects your data, we will tell you without undue delay.",
        `If you find a security problem, please report it privately to ${emailLink}.`,
      ],
    },
    {
      id: "your-rights",
      title: "Your choices and rights",
      blocks: [
        "You can edit your profile, delete workflows, runs and secrets, and disconnect apps inside ChainOS Cloud.",
        `Depending on where you live, you may also have the right to get a copy of your data, correct it, delete it, object to or limit how we use it, and complain to your local data protection authority. To use any of these, write to ${emailLink}. We answer within 30 days.`,
      ],
    },
    {
      id: "transfers",
      title: "Where data is processed",
      blocks: [
        `ChainOS is operated from ${country}, and the companies listed above may process data in other countries, including the United States and the European Union. By using ChainOS Cloud you understand that your data may be processed outside your own country.`,
      ],
    },
    {
      id: "children",
      title: "Children",
      blocks: [
        "ChainOS Cloud is not meant for anyone under 18, and we do not knowingly collect data from children.",
      ],
    },
    {
      id: "changes",
      title: "Changes to this policy",
      blocks: [
        "When we change this policy we update the date at the top. If a change matters to how your data is used, we will also tell you by email or in the app before it takes effect.",
      ],
    },
    {
      id: "contact",
      title: "Contact",
      blocks: [`Questions about privacy go to ${emailLink}.`],
    },
  ],
};

export const terms: LegalDocument = {
  title: "Terms of Service",
  lead: "The rules for using ChainOS Cloud and this website. The open-source software has its own license, and these terms do not change it.",
  updated: "2026-12-18",
  sections: [
    {
      id: "agreement",
      title: "The agreement",
      blocks: [
        `These terms are an agreement between you and ${operator}, the individual developer based in ${country} who operates ChainOS ("ChainOS", "we", "us"). They apply when you use the website at chainos.run, the documentation at docs.chainos.run, or ChainOS Cloud at ${cloudLink}. By creating an account or using the service, you agree to them. If you use ChainOS for a company, you agree on its behalf.`,
        "Our [Privacy Policy](/privacy) explains how we handle your data.",
      ],
    },
    {
      id: "open-source",
      title: "Open source and self-hosting",
      blocks: [
        `The ChainOS software is open source under the ${licenseLink}, and its code is on ${repoLink}. If you self-host ChainOS, that license governs your use of the software, not these terms. These terms cover the hosted service we run for you.`,
        "The ChainOS name and logo are not covered by the open-source license. See the [trademark policy](https://github.com/ahm0xc/ChainOS/blob/main/TRADEMARKS.md).",
      ],
    },
    {
      id: "account",
      title: "Your account",
      blocks: [
        [
          "You must be at least 18 years old.",
          "Give us accurate details and keep your sign-in details to yourself.",
          "You are responsible for what happens under your account, including what your workflows and connected AI agents do.",
          `Tell us at ${emailLink} if you think someone else has got into your account.`,
        ],
      ],
    },
    {
      id: "your-content",
      title: "Your workflows and data",
      blocks: [
        "Your workflows, the data that passes through them, and the secrets and credentials you store stay yours. You give us permission to store, process and transmit them only as needed to run the service for you.",
        "You are responsible for having the right to use the data you put through ChainOS, and for the accounts you connect to it.",
      ],
    },
    {
      id: "third-party-apps",
      title: "Apps you connect",
      blocks: [
        "ChainOS connects to services run by other companies, such as Google, GitHub, Discord, Notion and OpenRouter. Your use of each one is under that company's own terms. We are not responsible for those services, for changes they make, or for what they do with data your workflows send them.",
      ],
    },
    {
      id: "acceptable-use",
      title: "Acceptable use",
      blocks: [
        "Do not use ChainOS Cloud to:",
        [
          "Break the law or anyone else's rights.",
          "Send spam, phishing or malware.",
          "Attack, scan or overload systems you do not own or have permission to test.",
          "Collect personal data about people without a lawful reason.",
          "Get around plan limits, rate limits or security controls.",
          "Mine cryptocurrency, or run other workloads that have nothing to do with automating workflows.",
          "Resell the hosted service without our written agreement.",
        ],
        "We may pause a workflow or suspend an account that breaks these rules or puts the service or other users at risk. When we can, we will tell you first and give you a chance to fix it.",
      ],
    },
    {
      id: "plans",
      title: "Plans and payment",
      blocks: [
        [
          "ChainOS Cloud has a free plan and paid plans. Each plan has limits, such as the number of runs, shown in the app.",
          "Paid plans are billed in advance and renew automatically until you cancel. You can cancel at any time, and the plan stays active until the end of the period you paid for.",
          "Payments are handled by the payment processor named at checkout. Prices exclude taxes unless stated.",
          "Except where the law requires it, payments are not refundable. If something went wrong, write to us and we will sort it out fairly.",
          "We may change prices or plan limits. For paid plans we will tell you at least 30 days before a change applies to you.",
          "The free plan can change or end. We may remove free accounts that have been inactive for a long time, after emailing a warning.",
        ],
      ],
    },
    {
      id: "availability",
      title: "Availability and changes",
      blocks: [
        "We work to keep ChainOS Cloud running, but we do not promise it will always be available or free of errors. Features can be added, changed or removed. Keep your own copy of anything you cannot afford to lose. You can export your workflows, and you can always move to a self-hosted instance.",
      ],
    },
    {
      id: "ending",
      title: "Ending the agreement",
      blocks: [
        "You can stop using ChainOS Cloud and delete your account at any time. We may suspend or close an account that breaks these terms, that is used to harm others, or where the law requires it. If we shut down the service, we will give you at least 30 days' notice so you can export your work.",
      ],
    },
    {
      id: "warranty",
      title: "No warranty",
      blocks: [
        'ChainOS is provided "as is" and "as available". To the extent the law allows, we make no warranties of any kind, including that the service will fit a particular purpose, will run without interruption, or that a workflow will produce a correct result. You are responsible for checking what your workflows do.',
      ],
    },
    {
      id: "liability",
      title: "Limit of liability",
      blocks: [
        "To the extent the law allows, we are not liable for lost profits, lost data, or indirect or consequential damages. Our total liability for any claim about the service is limited to the amount you paid us in the 12 months before the claim, or 50 US dollars if that is greater.",
        "Nothing in these terms limits liability that cannot be limited by law, or takes away consumer rights you have where you live.",
      ],
    },
    {
      id: "changes",
      title: "Changes to these terms",
      blocks: [
        "When we change these terms we update the date at the top. For changes that matter, we will tell you by email or in the app at least 14 days before they take effect. If you keep using the service after that, you accept the new terms.",
      ],
    },
    {
      id: "law",
      title: "Governing law",
      blocks: [
        `These terms are governed by the laws of ${country}, and the courts of ${country} handle disputes about them. If you are a consumer, you keep any protections that the law of your own country gives you and that cannot be waived.`,
      ],
    },
    {
      id: "contact",
      title: "Contact",
      blocks: [`Questions about these terms go to ${emailLink}.`],
    },
  ],
};
