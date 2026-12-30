---
title: Publishing
description: How drafts, versions and the Active switch decide what runs.
---

A workflow has two copies: the **draft** you edit, and the **published version** that runs in production. Editing never changes what is live.

## Which copy runs

| How the run starts                      | What runs                            |
| --------------------------------------- | ------------------------------------ |
| The **Run** button in the editor        | The draft                            |
| A webhook's test URL                    | The draft                            |
| A webhook's production URL              | The published version, while Active  |
| A schedule                              | The published version, while Active  |
| A plugin trigger                        | The published version, while Active  |
| A Run Workflow node in another workflow | The published version, Active or not |

## Publish

Choose **Publish** in the editor. ChainOS checks the workflow, then saves the draft as the next numbered version.

Publishing a draft that matches an earlier version reuses that version's number.

## Turn it on

Publishing does not start anything. Turn on the **Active** switch to let webhooks, schedules and plugin triggers start runs.

A workflow is in one of three states:

| State              | Meaning                                      |
| ------------------ | -------------------------------------------- |
| **Draft**          | Never published.                             |
| **Published, off** | Has a version, but triggers do not start it. |
| **Active**         | Triggers start the published version.        |

Turning a workflow on also registers the webhooks that the [GitHub](/plugins/github/), [Google Forms](/plugins/google-forms/), [Linear](/plugins/linear/), [RevenueCat](/plugins/revenuecat/), [Shopify](/plugins/shopify/), [Typeform](/plugins/typeform/) and [Vercel](/plugins/vercel/) triggers need. Turning it off removes them.

## What blocks publishing

Publish shows the first problem it finds.

- Two nodes share a key.
- The workflow has no trigger.
- The workflow has more than one Manual Trigger.
- A trigger has an incoming connection.
- A connection leaves an output its node no longer has, such as a removed Switch case.
- The workflow has a cycle. Use a Loop node to repeat steps.
- A plugin node has no plugin chosen.
- A Schedule Trigger has a cron expression or time zone that is not valid.

Running the draft from the editor does not make all of these checks, so a draft can run and still fail to publish.

## Changing a live workflow

1. Edit the draft. The live version is not affected.
2. Run the draft from the editor until it does what you want.
3. Choose **Publish**. Triggers use the new version from then on.

To share the published workflow as a template, see [Templates](/guides/workflows/templates/).
