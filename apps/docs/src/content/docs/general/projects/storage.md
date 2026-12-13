---
title: Storage
description: A key-value store that lets workflows remember values between runs.
---

Each project has a key-value store. Workflows use it to remember something from one run to the next, such as a counter or the id of the last item they handled.

## Read and write values

Workflows use the [Storage node](/docs/general/nodes/data/#storage), which can get, set, delete and increment a value.

- A key is text, up to 200 characters.
- A value is any JSON, up to 256 KB.
- Every workflow in the project shares the same store, so two workflows can pass values through it.

## See what is stored

The **Storage** tab of a project lists each key with a preview of its value and when it last changed. You can delete a key there.

Values are added and changed by workflows, not on this page. A new project's store is empty until a Storage node writes to it.

## What storage is not

Storage holds JSON values, not files. Files travel between nodes inside a run and are not kept afterwards. See [Limits](/docs/general/reference/limits/#files).

Storage is not encrypted. Keep credentials in [secrets](/docs/general/projects/secrets/).
