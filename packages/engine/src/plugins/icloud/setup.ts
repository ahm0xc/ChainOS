import type { SetupDefinition, SetupStep } from "../setup.ts";

const steps: SetupStep[] = [
  {
    title: "Turn on two-factor authentication",
    body: "Apple only offers app-specific passwords when two-factor authentication is on for your Apple Account.",
  },
  {
    title: "Create an app-specific password",
    body: "Your normal password does not work here. Choose **Sign-In and Security**, then **App-Specific Passwords**, then **+**. Enter a name such as `ChainOS` and choose **Create**.",
    link: { label: "Open your Apple Account", url: "https://account.apple.com" },
  },
  {
    title: "Paste it here",
    body: "Enter your Apple Account email and the new password, which looks like `abcd-efgh-ijkl-mnop`. Changing your Apple Account password revokes it.",
  },
];

export const icloudSetup: SetupDefinition = { steps };

export const icloudMailSetup: SetupDefinition = {
  steps: [
    {
      title: "Check that you have an iCloud Mail address",
      body: "It ends in `@icloud.com`, `@me.com` or `@mac.com`. If you have none, turn on **iCloud Mail** in the iCloud settings of your iPhone, iPad or Mac.",
    },
    ...steps,
  ],
};
