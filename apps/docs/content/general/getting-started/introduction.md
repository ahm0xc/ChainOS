---
title: Introduction
description: What ChainOS is, and how its pieces fit together.
---

ChainOS is a workflow automation tool you host yourself. A workflow starts from a trigger, such as a webhook or a schedule, and then runs a chain of nodes: call an API, branch on the result, loop over a list, run some JavaScript, send a message.

It is a lightweight alternative to n8n. The whole app is one process with a SQLite file, so it runs on a small server or a Raspberry Pi.

## The pieces

- **Workflows** are graphs of nodes that you build on a canvas. Each one has a draft you edit and a published version that runs in production.
- **Triggers** start a workflow: the Run button, an incoming webhook, a schedule, or an event from a plugin.
- **Nodes** do the work. Built-in nodes cover HTTP requests, code, branching, loops and stored values.
- **Plugins** add nodes for outside services, such as Gmail, GitHub and Discord. You install a plugin by saving its credentials once.
- **Projects** group workflows with the secrets, plugins and stored values they share.
- **Runs** are the history. Every run records each step with its input and output, so you can see what happened.

## Two ways to build

You can build every workflow by hand in the [editor](/general/workflows/editor/).

ChainOS also runs an [MCP server](/general/agents/connect/). A coding agent such as Claude Code, Codex, opencode or Cursor can connect to your account, then build, publish and run workflows for you. Both ways edit the same workflows, so you can start with an agent and finish by hand.

## Principles

- **Self-hosted.** Your workflows, credentials and run history stay in a database file on your machine.
- **Small.** Nothing is built on your server. Both install paths download a release.
- **Safe by default.** Code runs in a sandbox apart from the server, saved secrets can never be read back, and workflows cannot call your private network unless you allow it.

## Where to run it

- **Self-hosted.** Run ChainOS on your own machine today. See the [Self-hosted](/self-hosted/overview/) docs.
- **Cloud.** Use the hosted version at [app.chainos.run](https://app.chainos.run), with nothing to install. See the [Cloud](/cloud/overview/) docs.

These General docs apply to both.

## Next

- [Concepts](/general/getting-started/concepts/) explains the terms used across these docs.
- [The editor](/general/workflows/editor/) shows how to build a workflow.
- [Installation](/self-hosted/installation/) gets a self-hosted ChainOS running.
