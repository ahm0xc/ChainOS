---
title: Storage
description: A key-value store that lets workflows remember values between runs.
---

Each project has a key-value store. Workflows use it to remember something from one run to the next, such as a counter or the id of the last item they handled.

## Read and write values

Workflows use the [Storage node](/general/nodes/data/#storage), which can get, set, delete and increment a value.

- A key is text, up to 200 characters.
- A value is any JSON, up to 256 KB.
- Every workflow in the project shares the same store, so two workflows can pass values through it.

## See and edit what is stored

The **Storage** tab of a project lists each key with when it last changed. Select a key to see its value in an editor.

- **Change a value.** Edit the JSON and select **Save**, or press Cmd+S (Ctrl+S on Windows and Linux). **Discard** puts back the saved value. Save is off while the JSON is invalid, and the editor says what is wrong.
- **Tidy a value.** **Format JSON** re-indents the value.
- **Add a key.** Select **New key**. A new row appears at the top of the list: type the key's name and press Enter, then write its JSON value in the editor and select **Add key**. Text needs quotes, like `"hello"`; numbers, `true`, `false`, `null`, lists and objects are written as they are. A name that already exists is refused, so you never overwrite a key by accident. Esc or **Discard** drops the new key.
- **Delete a key.** Use the bin icon in the key's header.

Unsaved edits stay in the editor if you switch to another key, and are lost when you leave the page. A workflow that writes the key while you edit it does not touch your draft, but **Save** replaces whatever the workflow wrote.

A new project's store is empty until you add a key or a Storage node writes to it.

## What storage is not

Storage holds JSON values, not files. Files travel between nodes inside a run and are not kept afterwards. See [Limits](/general/reference/limits/#files).

Storage is not encrypted. Keep credentials in [secrets](/general/projects/secrets/).
