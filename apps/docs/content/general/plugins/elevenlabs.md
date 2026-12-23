---
title: ElevenLabs
description: Turn text into speech, transcribe audio, and make sound effects and music.
---

The ElevenLabs plugin makes speech, sound effects and music, and turns audio into text. Usage is billed to your ElevenLabs credits.

## Set up

::steps

:::step{title="Open the API keys page"}
Sign in at [elevenlabs.io](https://elevenlabs.io) and open the [API keys page](https://elevenlabs.io/app/settings/api-keys). It is also in your profile menu, under **Settings**, then **API Keys**.
:::

:::step{title="Create a key"}
Choose **Create API Key** and enter a name, such as `ChainOS`. Set a credit limit, and switch every endpoint your workflows do not use to **No Access**. Leave **Text to Speech** on for speech. Choose **Create**, then copy the key. It starts with `sk_`.

::::danger
ElevenLabs shows the key only once.
::::

::::note
Usage is billed to your ElevenLabs credits, so a credit limit on the key is worth setting.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **ElevenLabs**. Paste the key into **API key**, choose **Test**, then **Add plugin**. **Test** reports the plan and the credits left.

::::note
A key that cannot read the subscription still passes the test, but **Get Subscription** will not work with it.
::::

:::

::

## Actions

| Node                      | What it does                                                   |
| ------------------------- | -------------------------------------------------------------- |
| **Text to Speech**        | Speaks text in a voice and returns an audio file.              |
| **Speech to Text**        | Transcribes an audio or video file, or a link to one.          |
| **Generate Sound Effect** | Makes an audio file from a description of a sound.             |
| **Voice Changer**         | Makes recorded speech sound like another voice.                |
| **Voice Isolator**        | Removes background noise and music so only the voice is left.  |
| **Compose Music**         | Makes a song from a description.                               |
| **Text to Dialogue**      | Turns lines spoken by several voices into one audio file.      |
| **List Voices**           | Finds the voices in your account and their ids.                |
| **Get Voice**             | Reads one voice with its labels and saved settings.            |
| **List Models**           | Lists the speech models, what they can do and their languages. |
| **Get Subscription**      | Reads the plan and how many credits are used and left.         |

Nodes that make audio return it as a file value in `audio`. Pass it to another node, such as Google Drive's **Create File**:

```text
{{ nodes.speech_1.audio }}
```

### Text to Speech

| Field                           | Notes                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------- |
| **Voice**                       | A voice id. Use **List Voices** to find one.                                  |
| **Text**                        | What to say.                                                                  |
| **Model**                       | A model id, typed in. `eleven_multilingual_v2` by default.                    |
| **Language**                    | Optional. An ISO 639-1 code that forces the language.                         |
| **Audio format**                | MP3, Opus, WAV, PCM, μ-law or A-law. MP3 at 44.1 kHz and 128 kbps by default. |
| **Stability**                   | Optional. 0 to 1. Empty keeps the voice's own setting.                        |
| **Similarity**                  | Optional. 0 to 1.                                                             |
| **Style exaggeration**          | Optional. 0 to 1.                                                             |
| **Speed**                       | Optional. 0.5 to 2. 1 is normal speed.                                        |
| **Speaker boost**               | **Voice default**, **On** or **Off**.                                         |
| **Spell out numbers and dates** | **Automatic**, **Always** or **Never**.                                       |
| **Seed**                        | Optional. The same seed and settings give similar results.                    |
| **Text before**, **Text after** | Optional. The text around this clip, so joined clips flow naturally.          |
| **File name**                   | Optional. The extension follows the audio format.                             |
| **Timeout in seconds**          | 120 by default, 600 at most.                                                  |

```json
{
  "audio": { "name": "speech.mp3", "mimeType": "audio/mpeg", "size": 48213 },
  "voiceId": "JBFqnCBsd6RMkjVDRZzb",
  "modelId": "eleven_multilingual_v2",
  "outputFormat": "mp3_44100_128",
  "characterCost": 118,
  "requestId": "7c2f1a9be04d4b6f8e1c3d5a2b9f0e71"
}
```

`characterCost` and `requestId` are `null` when ElevenLabs does not report them.

### Speech to Text

| Field                          | Notes                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| **Audio**                      | A file value from another node, or a link to a hosted file or a YouTube or TikTok video. |
| **Model**                      | `scribe_v3` by default. `scribe_v2_medical` is tuned for clinical audio.                 |
| **Language**                   | Optional. An ISO 639-1 or 639-3 code. Empty detects the language.                        |
| **Tell speakers apart**        | Off by default.                                                                          |
| **Most speakers**              | Optional. 1 to 32, when speakers are told apart.                                         |
| **Tag sounds like (laughter)** | On by default.                                                                           |
| **Leave out filler words**     | Off by default.                                                                          |
| **Timestamps**                 | **Per word**, **Per character** or **None**.                                             |
| **Timeout in seconds**         | 120 by default, 600 at most.                                                             |

```json
{
  "text": "Thanks for calling. How can I help you today?",
  "languageCode": "eng",
  "languageProbability": 0.98,
  "audioDurationSeconds": 3.2,
  "transcriptionId": "tr_8f2c1d9a",
  "speakers": ["speaker_0"],
  "words": [
    { "text": "Thanks", "type": "word", "start": 0.12, "end": 0.46, "speakerId": "speaker_0" }
  ]
}
```

Each word has its `start` and `end` in seconds. A tagged sound has the type `audio_event`. Spaces are left out of `words`.

### Generate Sound Effect

Takes a **Description**, an optional **Length in seconds** from 0.5 to 30, an optional **Prompt influence** from 0 to 1, and **Loop smoothly**. The model is **Sound Effects v3** by default, and **Sound Effects v2** is still there but deprecated.

### Voice Changer

Takes the **Audio** as a file value and the **New voice** as a voice id, and keeps the timing and emotion of the recording. The model is `eleven_voice_changer_v2` by default. **Remove background noise** is off by default.

### Voice Isolator

Takes the **Audio** as a file value and returns an MP3 file with only the voice left, in `audio`.

### Compose Music

Takes a **Prompt**, an optional **Length in seconds** from 3 to 600, and **Instrumental only**. The model is `music_v1` by default, with `music_v2` and `music_v2_5` to choose from. **Audio format** is the model's default unless you pick one.

**Timeout in seconds** is 300 by default here, because songs often take a minute or more. The output has the song in `audio` and its id at ElevenLabs in `songId`.

### Text to Dialogue

**Lines** is a JSON list of lines in order, each with `text` and a `voiceId`:

```json
[
  { "text": "[cheerfully] Hello, how are you?", "voiceId": "JBFqnCBsd6RMkjVDRZzb" },
  { "text": "Great, thanks!", "voiceId": "EXAVITQu4vr4xnSDxMaL" }
]
```

A dialogue can use up to 10 different voices. The model is `eleven_v3` by default, and **Stability** is optional, from 0 to 1. The output has the audio in `audio` and the number of lines in `lines`.

### List Voices

Filters by **Search**, **Category** and **Voice type**, and returns up to **Most results** voices, 50 by default and 100 at most. When `hasMore` is true, put `nextPageToken` in **Page token** to get the next page.

Each voice has its `voiceId`, `name`, `category`, `description`, `labels` and `previewUrl`.

### List Models

**Models for** keeps only models that work with **Text to Speech** or **Voice Changer**. **Search** keeps models whose id or name contains the text.

### Get Subscription

Returns the plan in `tier`, the credits used, included and left in `characterCount`, `characterLimit` and `charactersRemaining`, and when they reset in `nextResetAt`, as an ISO date.

## Good to know

- ElevenLabs counts credits as characters.
- Some audio formats need a paid plan, such as MP3 at 192 kbps on Creator and up, and WAV or PCM at 44.1 kHz on Pro and up.
- Audio sent to ElevenLabs as a file can be just under 5 MB in every mode. A link given to **Speech to Text** does not count toward that.
- The audio that comes back is a file, so it follows the [file size limit](/general/reference/limits/#files). In the `default` mode that is 5 MB, about five minutes of MP3 at 128 kbps.
- These nodes can run for up to 10 minutes, longer than other nodes, because long audio and songs can be slow.
- A rejected key, running out of credits and rate limits each fail the node with a message that says so.
