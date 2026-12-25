---
title: Telegram
description: Run a Telegram bot that reads and sends messages, files and buttons.
---

The Telegram plugin connects a bot to your workflows. It starts a workflow when someone writes to the bot or presses one of its buttons, and it sends messages, files and buttons back.

## Set up

::steps

:::step{title="Create a bot"}
In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, then choose a name and a username ending in `bot`.
:::

:::step{title="Let it read group messages"}
In a group, a bot only sees commands and replies to it. To let it read every message, send `/setprivacy` to BotFather, pick the bot and choose **Disable**, then remove the bot from the group and add it again.
:::

:::step{title="Add it in ChainOS"}
Copy the token BotFather gave you. In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Telegram**. Paste the token into **Bot token**, choose **Test**, which shows the bot's username, then **Add plugin**.
:::

::

A bot cannot start a conversation. A person has to send it a message first, or add it to a group or channel.

## Trigger

**Telegram Update** starts the workflow when something happens to your bot.

| Field                | Notes                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Events**           | **Messages**, **Commands**, **Button presses**, **Edited messages**, **Channel posts** or **Every update**. |
| **Commands**         | Shown for commands. Such as `/start, /help`. Empty means any command. `/help@yourbot` counts as `/help`.    |
| **Only these chats** | Optional. Chat IDs separated by commas or lines. Updates from other chats are skipped.                      |

**Every update** is what Telegram sends by default, which leaves out message reactions and member changes.

- It runs only while the workflow is published and on. Turning it on tells Telegram where to send updates, and turning it off removes that. Updates that were waiting when it is turned on are delivered.
- A bot sends its updates to one address. Only one trigger can use each bot, so use a separate bot for each workflow. Turning on a second one fails with a message, and so does a bot that another service already uses.
- Telegram needs a public HTTPS address. If you host ChainOS yourself, set `BETTER_AUTH_URL` to an `https://` address that the internet can reach.
- Telegram can deliver an update twice. Use `updateId` to skip repeats.

```json
{
  "updateId": 815204301,
  "type": "message",
  "chatId": 123456789,
  "chat": { "id": 123456789, "type": "private", "title": null, "username": "janedoe" },
  "from": {
    "id": 123456789,
    "username": "janedoe",
    "firstName": "Jane",
    "lastName": "Doe",
    "languageCode": "en",
    "isBot": false
  },
  "messageId": 42,
  "text": "/start hello",
  "command": "/start",
  "args": "hello",
  "callbackQueryId": null,
  "callbackData": null,
  "file": null,
  "date": "2026-01-15T09:30:00.000Z",
  "update": { "update_id": 815204301 }
}
```

`text` is the text of a message or the caption of a file. For a button press, it is the text of the message the button is on. When a message has a file, `file` is `{ fileId, type, name, mimeType, size }`, using the largest size of a photo.

## Actions

| Node                    | What it does                                                    |
| ----------------------- | --------------------------------------------------------------- |
| **Send Message**        | Sends text, with optional buttons.                              |
| **Send File**           | Sends a photo, document, audio, video, voice note or animation. |
| **Edit Message**        | Changes the text and buttons of a message the bot sent.         |
| **Delete Message**      | Deletes a message.                                              |
| **Answer Button Press** | Stops the loading spinner of a button and can show a notice.    |
| **Show Typing**         | Shows that the bot is typing or sending something.              |
| **Download File**       | Turns a file sent to the bot into a file other nodes can use.   |
| **Get Chat**            | Looks up a chat, group or channel.                              |

**Chat ID** is a number, negative for groups, or `@channelusername`. To reply where the update came from, use `{{ trigger.chatId }}`.

### Send Message

| Field                  | Notes                                           |
| ---------------------- | ----------------------------------------------- |
| **Message**            | Up to 4096 characters.                          |
| **Formatting**         | **Plain text**, **HTML** or **MarkdownV2**.     |
| **Buttons**            | Optional. See [Buttons](#buttons).              |
| **Reply to message**   | Optional. The ID of a message in the same chat. |
| **Send silently**      | The message arrives without a sound.            |
| **Hide link previews** | Leaves out the preview card of links.           |

With HTML or MarkdownV2, Telegram counts the characters left after formatting and checks the limit itself.

```json
{
  "messageId": 43,
  "chatId": 123456789,
  "text": "Thanks, your order is on its way.",
  "date": "2026-01-15T09:30:05.000Z",
  "file": null
}
```

### Buttons

Write one button per line. Each line becomes its own row. A button with a link opens it, and a button with data starts **Telegram Update** with that data in `callbackData`.

```text
Approve | approve
Reject | reject
Open order | https://example.com/orders/1
```

For several buttons in a row, give a JSON list of rows:

```json
[
  [
    { "text": "Approve", "callback_data": "approve" },
    { "text": "Reject", "callback_data": "reject" }
  ]
]
```

The lines and the `|` that split the buttons are the ones you type. A value filled in by `{{ }}` stays inside the label or the data you put it in, even when it holds a `|` or a line break. An expression that is the whole field gives the whole list, and one that is a whole line gives a whole button, such as `Yes | yes`.

Button data can be up to 64 bytes.

To handle presses in the same workflow as messages, set **Events** to **Every update** and branch on `type`. After a press, use **Answer Button Press** with `{{ trigger.callbackQueryId }}` so the button stops spinning.

### Send File

**File** takes a file from an earlier node such as `{{ nodes.drive_download_1.file }}`, a public link, a Telegram file ID or `{{ trigger.file }}`. Uploads can be up to 50 MB, or 10 MB for photos, and no larger than the server's request limit. A file ID only works with the same kind of file it came from. **Voice note** expects OGG, MP3 or M4A audio. **Caption** can be up to 1024 characters.

### Edit Message

Takes the chat, the message ID and the new text. Leaving **Buttons** empty removes the buttons. A message that already has this content counts as success, with `modified` set to `false`.

### Download File

**File ID** takes `{{ trigger.file.fileId }}` or `{{ trigger.file }}`. The result is `{ fileId, file }`, and `file` can go into speech to text, such as **ElevenLabs**, or a vision model:

```text
{{ nodes.telegram_download_1.file }}
```

Telegram lets bots download files up to 20 MB.
