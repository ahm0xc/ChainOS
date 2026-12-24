import type { SetupDefinition } from "../setup.ts";

export const youtubeKeySetup: SetupDefinition = {
  steps: [
    {
      title: "Pick a Google Cloud project",
      body: "It is free. Skip this if you already have one.",
      link: { label: "Create a project", url: "https://console.cloud.google.com/projectcreate" },
    },
    {
      title: "Turn on the YouTube Data API v3",
      body: "Check that your project is selected at the top of the page, then choose **Enable**.",
      link: {
        label: "Open the YouTube Data API v3",
        url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
      },
    },
    {
      title: "Create an API key",
      body: "Choose **Create credentials**, then **API key**, and copy it. It starts with `AIza`. Under **API restrictions**, limit it to **YouTube Data API v3**.",
      link: {
        label: "Open Credentials",
        url: "https://console.cloud.google.com/apis/credentials",
      },
    },
  ],
};
