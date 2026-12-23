---
title: Concepts
description: The terms used across ChainOS and these docs.
---

## Project

A project groups workflows with the secrets, plugins and stored values they share. A workflow can only use what is in its own project. Every account starts with a project called Personal. See [Projects](/general/projects/overview/).

## Workflow

A workflow is a graph: a trigger, then nodes joined by connections. A workflow can have up to 200 nodes and 600 connections.

## Draft and published version

Editing a workflow changes its **draft**, which saves by itself. **Publish** copies the draft into a numbered **version**. Webhooks, schedules and other workflows run the published version, and only while the workflow is **Active**. See [Publishing](/general/workflows/publishing/).

## Trigger

A trigger is the node a run starts from. The built-in triggers are Manual Trigger, Webhook Trigger and Schedule Trigger, and some plugins add their own. See [Triggers](/general/workflows/triggers/).

## Node and key

A node is one step. Each node has a **key**, such as `http_1`, that is unique in its workflow. Other nodes read its output as `nodes.http_1`. You can rename a key, and ChainOS updates the expressions that use it.

## Expression

An expression is JavaScript inside double braces, such as `{{ trigger.body.email }}`. You can put one in almost any field to use data from the trigger, from earlier nodes or from secrets. See [Expressions](/general/workflows/expressions/).

## Run and step

A run is one execution of a workflow. It records a **step** for each node that ran, with the node's input, output and duration. See [Runs](/general/workflows/runs/).

## Secret

A secret is an encrypted value, such as an API key, that workflows read as `secrets.NAME`. A saved value is never shown again, and it is hidden in run history. See [Secrets](/general/projects/secrets/).

## Plugin

A plugin adds nodes for an outside service. Installing one saves a named set of credentials in a project, and the plugin's nodes then appear in that project's workflows. See [Plugins](/general/plugins/overview/).

## Template

A template is a portable copy of a published workflow, without credentials, secret values or run history. See [Templates](/general/workflows/templates/).

## Storage

Storage is a key-value store that each project has. The Storage node reads and writes it, so a workflow can remember a value between runs. See [Storage](/general/projects/storage/).
