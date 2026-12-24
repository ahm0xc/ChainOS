import type { SetupDefinition } from "../setup.ts";

export const s3Setup: SetupDefinition = {
  steps: [
    {
      title: "Get keys from Amazon S3",
      body: "In the IAM console, create a user with access to your bucket, then choose **Security credentials** and **Create access key**. Leave the endpoint URL empty and set the bucket's region.",
      link: {
        label: "Open the IAM console",
        url: "https://console.aws.amazon.com/iam/home#/users",
      },
    },
    {
      title: "Or get keys from Cloudflare R2",
      body: "In the Cloudflare dashboard, choose **R2**, then **Manage API tokens**, and create a token with **Object Read & Write**. Use `https://<account-id>.r2.cloudflarestorage.com` as the endpoint URL, without a bucket name at the end, and `auto` as the region.",
      link: { label: "Open the Cloudflare dashboard", url: "https://dash.cloudflare.com/" },
    },
    {
      title: "Or get keys from MinIO",
      body: "In the MinIO Console choose **Access Keys**, then **Create access key**, or run `mc admin accesskey create`. The endpoint URL is the address of the S3 API, often on port 9000, not the Console's.",
      link: {
        label: "Read about MinIO access keys",
        url: "https://min.io/docs/minio/linux/reference/minio-mc-admin/mc-admin-accesskey-create.html",
      },
    },
    {
      title: "Other providers",
      body: "Backblaze B2, DigitalOcean Spaces, Wasabi, Hetzner, Supabase Storage and others work the same way: copy the S3 endpoint URL, region, access key ID and secret access key from their dashboard.",
    },
  ],
};

export const s3WebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Make up a webhook secret",
      body: "Use a long random string without spaces, for example the result of `openssl rand -hex 32`, and paste it below. Then copy the **Production URL** of the **Bucket Event** trigger.",
    },
    {
      title: "MinIO: add a webhook target",
      body: "Run `mc admin config set myminio notify_webhook:chainos endpoint=<URL> auth_token=<secret>`, restart with `mc admin service restart myminio`, then run `mc event add myminio/my-bucket arn:minio:sqs::chainos:webhook --event put,delete`.",
      link: {
        label: "Read about MinIO webhooks",
        url: "https://min.io/docs/minio/linux/administration/monitoring/publish-events-to-webhook.html",
      },
    },
    {
      title: "AWS: send events to EventBridge",
      body: "In the bucket's **Properties**, turn on **Amazon EventBridge** notifications.",
      link: { label: "Open the S3 console", url: "https://console.aws.amazon.com/s3/home" },
    },
    {
      title: "AWS: add an API destination",
      body: "In EventBridge, create a connection with **API key** authorization, the key name `x-chainos-secret` and your secret as its value. Create an API destination with the method **POST** and the trigger's URL. Then create a rule for the source `aws.s3` with that destination as its target.",
      link: { label: "Open EventBridge", url: "https://console.aws.amazon.com/events/home" },
    },
  ],
};
