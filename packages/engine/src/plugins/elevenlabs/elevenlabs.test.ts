import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf, textOfBytes } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { formDataOf } from "./api.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const downloads: { request: PluginHttpRequest; name: string }[] = [];
  const queue = [...replies];
  return {
    requests,
    downloads,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
      },
      downloadFile: async (
        input: PluginHttpRequest,
        file: { name: string },
      ): Promise<HttpFileResponse> => {
        downloads.push({ request: input, name: file.name });
        const reply = queue.shift() ?? {};
        const status = reply.status ?? 200;
        return {
          status,
          headers: reply.headers ?? {},
          body: reply.body ?? "",
          file:
            status < 400
              ? fileValueOf({
                  name: file.name,
                  mimeType: "audio/mpeg",
                  bytes: new Uint8Array([1, 2, 3]),
                })
              : null,
        };
      },
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const key = { apiKey: "sk_test_123" };

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = key,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http: fake.http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

const clip = fileValueOf({
  name: "call.wav",
  mimeType: "audio/wav",
  bytes: new Uint8Array([82, 73, 70, 70]),
});

function formTextOf(request: PluginHttpRequest | undefined) {
  return textOfBytes(request?.bodyBytes ?? new Uint8Array());
}

function formField(form: string, name: string) {
  const match = form.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`));
  return match?.[1] ?? null;
}

describe("elevenlabs plugin", () => {
  test("is registered with raised http limits and an api key install", () => {
    const plugin = plugins.find((item) => item.id === "elevenlabs");
    expect(plugin?.hosts).toEqual(["api.elevenlabs.io"]);
    expect(plugin?.http.maxTimeoutMs).toBe(600_000);
    expect(installOf("elevenlabs", "api_key")?.fields.map((field) => field.name)).toEqual([
      "apiKey",
    ]);
  });

  test("text to speech sends the key, voice, model, format and settings", async () => {
    const { output, downloads } = await runAction(
      "elevenlabs.text_to_speech",
      {
        voiceId: " JBFqnCBsd6RMkjVDRZzb ",
        text: "Hello there",
        outputFormat: "wav_24000",
        stability: "0.4",
        speed: "1.1",
        speakerBoost: "off",
        languageCode: "en",
        seed: "7",
        fileName: "greeting.mp3",
      },
      [{ headers: { "character-cost": "11", "request-id": "req_1" } }],
    );
    expect(downloads).toEqual([
      {
        name: "greeting.wav",
        request: {
          method: "POST",
          url: "https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb",
          query: { output_format: "wav_24000" },
          headers: { "xi-api-key": "sk_test_123" },
          json: {
            text: "Hello there",
            model_id: "eleven_multilingual_v2",
            language_code: "en",
            voice_settings: { stability: 0.4, speed: 1.1, use_speaker_boost: false },
            seed: 7,
          },
          timeoutMs: 120_000,
          failOnErrorStatus: false,
        },
      },
    ]);
    expect(output).toEqual({
      audio: { name: "greeting.wav", mimeType: "audio/mpeg", size: 3, base64: "AQID" },
      voiceId: "JBFqnCBsd6RMkjVDRZzb",
      modelId: "eleven_multilingual_v2",
      outputFormat: "wav_24000",
      characterCost: 11,
      requestId: "req_1",
    });
  });

  test("text to speech checks its input and explains errors", async () => {
    const config = { voiceId: "abc", text: "Hi" };
    await expect(runAction("elevenlabs.text_to_speech", { voiceId: "abc" })).rejects.toThrow(
      "Enter the text to speak",
    );
    await expect(
      runAction("elevenlabs.text_to_speech", { ...config, stability: "3" }),
    ).rejects.toThrow("Stability must be a number from 0 to 1");
    await expect(
      runAction("elevenlabs.text_to_speech", { ...config, voiceId: "a/b" }),
    ).rejects.toThrow("not a valid voice ID");
    await expect(runAction("elevenlabs.text_to_speech", config, [{ status: 401 }])).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(runAction("elevenlabs.text_to_speech", config, [{ status: 402 }])).rejects.toThrow(
      "does not have enough credits",
    );
    await expect(runAction("elevenlabs.text_to_speech", config, [{ status: 429 }])).rejects.toThrow(
      "rate limiting",
    );
    await expect(
      runAction("elevenlabs.text_to_speech", config, [
        {
          status: 400,
          body: { detail: { type: "validation_error", message: "Text is too long." } },
        },
      ]),
    ).rejects.toThrow("Text is too long. (status 400)");
    await expect(
      runAction("elevenlabs.text_to_speech", config, [
        { status: 422, body: { detail: [{ loc: ["body", "text"], msg: "Field required" }] } },
      ]),
    ).rejects.toThrow("text: Field required");
    await expect(runAction("elevenlabs.text_to_speech", config, [], {})).rejects.toThrow(
      "no API key",
    );
  });

  test("speech to text uploads a file as multipart form data", async () => {
    const { output, requests } = await runAction(
      "elevenlabs.speech_to_text",
      { audio: clip, diarize: "yes", numSpeakers: "2", removeFillers: "yes" },
      [
        {
          body: {
            language_code: "eng",
            language_probability: 0.97,
            text: "Hi there",
            words: [
              { text: "Hi", type: "word", start: 0, end: 0.3, speaker_id: "speaker_0" },
              { text: " ", type: "spacing", start: 0.3, end: 0.35, speaker_id: "speaker_0" },
              { text: "there", type: "word", start: 0.35, end: 0.7, speaker_id: "speaker_1" },
            ],
            audio_duration_secs: 0.8,
            transcription_id: "tr_1",
          },
        },
      ],
    );
    const request = requests[0];
    expect(request?.url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(request?.method).toBe("POST");
    expect(request?.headers?.["xi-api-key"]).toBe("sk_test_123");
    expect(request?.headers?.["Content-Type"]).toMatch(/^multipart\/form-data; boundary=/);
    const form = formTextOf(request);
    expect(form).toContain('name="file"; filename="call.wav"\r\nContent-Type: audio/wav');
    expect(formField(form, "model_id")).toBe("scribe_v3");
    expect(formField(form, "diarize")).toBe("true");
    expect(formField(form, "num_speakers")).toBe("2");
    expect(formField(form, "no_verbatim")).toBe("true");
    expect(formField(form, "tag_audio_events")).toBe("true");
    expect(formField(form, "timestamps_granularity")).toBe("word");
    expect(output).toEqual({
      text: "Hi there",
      languageCode: "eng",
      languageProbability: 0.97,
      audioDurationSeconds: 0.8,
      transcriptionId: "tr_1",
      speakers: ["speaker_0", "speaker_1"],
      words: [
        { text: "Hi", type: "word", start: 0, end: 0.3, speakerId: "speaker_0" },
        { text: "there", type: "word", start: 0.35, end: 0.7, speakerId: "speaker_1" },
      ],
    });
  });

  test("speech to text sends a link as source_url and rejects other input", async () => {
    const { requests } = await runAction(
      "elevenlabs.speech_to_text",
      { audio: "https://example.com/talk.mp3", languageCode: "de" },
      [{ body: { text: "Hallo", words: [] } }],
    );
    const form = formTextOf(requests[0]);
    expect(formField(form, "source_url")).toBe("https://example.com/talk.mp3");
    expect(formField(form, "language_code")).toBe("de");
    expect(form).not.toContain('name="file"');
    expect(form).not.toContain('name="num_speakers"');
    await expect(runAction("elevenlabs.speech_to_text", { audio: "not a file" })).rejects.toThrow(
      "must be a file from another node",
    );
    const big = fileValueOf({
      name: "big.wav",
      mimeType: "audio/wav",
      bytes: new Uint8Array(defaultLimits.maxHttpRequestBytes),
    });
    await expect(runAction("elevenlabs.speech_to_text", { audio: big })).rejects.toThrow(
      "larger than",
    );
    await expect(
      runAction("elevenlabs.speech_to_text", { audio: clip }, [{ body: { detail: "odd" } }]),
    ).rejects.toThrow("did not return a transcript");
  });

  test("generate sound effect sends the options and returns the audio", async () => {
    const { output, downloads } = await runAction(
      "elevenlabs.generate_sound_effect",
      { text: "Rain on a roof", durationSeconds: "4", promptInfluence: "0.6", loop: "yes" },
      [{ headers: { "character-cost": "160" } }],
    );
    expect(downloads[0]?.request).toMatchObject({
      method: "POST",
      url: "https://api.elevenlabs.io/v1/sound-generation",
      query: { output_format: "mp3_44100_128" },
      json: {
        text: "Rain on a roof",
        model_id: "eleven_text_to_sound_v3",
        loop: true,
        duration_seconds: 4,
        prompt_influence: 0.6,
      },
    });
    expect(downloads[0]?.name).toBe("sound-effect.mp3");
    expect(output).toMatchObject({ characterCost: 160, requestId: null });
    await expect(
      runAction("elevenlabs.generate_sound_effect", { text: "x", durationSeconds: "31" }),
    ).rejects.toThrow("Length in seconds must be a number from 0.5 to 30");
  });

  test("voice changer uploads audio to the voice changer endpoint", async () => {
    const { output, downloads } = await runAction(
      "elevenlabs.change_voice",
      {
        audio: clip,
        voiceId: "voice_1",
        removeBackgroundNoise: "yes",
        outputFormat: "opus_48000_64",
      },
      [{}],
    );
    const request = downloads[0]?.request;
    expect(request?.url).toBe("https://api.elevenlabs.io/v1/voice-changer/voice_1");
    expect(request?.query).toEqual({ output_format: "opus_48000_64" });
    const form = formTextOf(request);
    expect(form).toContain('name="audio"; filename="call.wav"');
    expect(formField(form, "model_id")).toBe("eleven_voice_changer_v2");
    expect(formField(form, "remove_background_noise")).toBe("true");
    expect(downloads[0]?.name).toBe("changed-voice.opus");
    expect(output).toMatchObject({ voiceId: "voice_1", modelId: "eleven_voice_changer_v2" });
  });

  test("voice isolator uploads audio and returns an mp3", async () => {
    const { output, downloads } = await runAction("elevenlabs.isolate_voice", { audio: clip }, [
      { headers: { "request-id": "req_9" } },
    ]);
    expect(downloads[0]?.request.url).toBe("https://api.elevenlabs.io/v1/audio-isolation");
    expect(downloads[0]?.request.query).toBeUndefined();
    expect(formTextOf(downloads[0]?.request)).toContain('name="audio"; filename="call.wav"');
    expect(output).toMatchObject({ audio: { name: "isolated-voice.mp3" }, requestId: "req_9" });
    await expect(
      runAction("elevenlabs.isolate_voice", { audio: clip }, [
        { status: 403, body: { detail: { message: "Missing permission audio_isolation" } } },
      ]),
    ).rejects.toThrow("refused the request: Missing permission audio_isolation");
  });

  test("compose music sends the prompt and length in milliseconds", async () => {
    const { output, downloads } = await runAction(
      "elevenlabs.compose_music",
      { prompt: "Lo-fi beat", lengthSeconds: "30", forceInstrumental: "yes" },
      [{ headers: { "song-id": "song_1" } }],
    );
    expect(downloads[0]?.request).toMatchObject({
      url: "https://api.elevenlabs.io/v1/music",
      query: {},
      timeoutMs: 300_000,
      json: {
        prompt: "Lo-fi beat",
        model_id: "music_v1",
        force_instrumental: true,
        music_length_ms: 30_000,
      },
    });
    expect(output).toMatchObject({ outputFormat: "auto", songId: "song_1" });
  });

  test("text to dialogue turns lines into inputs", async () => {
    const { output, downloads } = await runAction(
      "elevenlabs.text_to_dialogue",
      {
        lines: '[{ "text": "Hi", "voiceId": "a" }, { "text": "Hello", "voice_id": "b" }]',
        stability: "0.5",
      },
      [{}],
    );
    expect(downloads[0]?.request).toMatchObject({
      url: "https://api.elevenlabs.io/v1/text-to-dialogue",
      json: {
        inputs: [
          { text: "Hi", voice_id: "a" },
          { text: "Hello", voice_id: "b" },
        ],
        model_id: "eleven_v3",
        settings: { stability: 0.5 },
      },
    });
    expect(output).toMatchObject({ lines: 2, modelId: "eleven_v3" });
    await expect(
      runAction("elevenlabs.text_to_dialogue", { lines: '[{ "text": "Hi" }]' }),
    ).rejects.toThrow("Line 1 has no voiceId");
    await expect(runAction("elevenlabs.text_to_dialogue", { lines: "[" })).rejects.toThrow(
      "not valid JSON",
    );
  });

  test("list voices passes filters and trims each voice", async () => {
    const { output, requests } = await runAction(
      "elevenlabs.list_voices",
      { search: "george", category: "premade", pageSize: "20", pageToken: "abc" },
      [
        {
          body: {
            voices: [
              {
                voice_id: "JBFqnCBsd6RMkjVDRZzb",
                name: "George",
                category: "premade",
                labels: { accent: "british" },
                preview_url: "https://example.com/george.mp3",
                samples: null,
              },
            ],
            has_more: true,
            total_count: 7,
            next_page_token: "next",
          },
        },
      ],
    );
    expect(requests[0]).toMatchObject({
      url: "https://api.elevenlabs.io/v2/voices",
      query: {
        page_size: "20",
        include_total_count: "true",
        search: "george",
        next_page_token: "abc",
        category: "premade",
      },
    });
    expect(output).toEqual({
      count: 1,
      total: 7,
      hasMore: true,
      nextPageToken: "next",
      voices: [
        {
          voiceId: "JBFqnCBsd6RMkjVDRZzb",
          name: "George",
          category: "premade",
          description: null,
          labels: { accent: "british" },
          previewUrl: "https://example.com/george.mp3",
        },
      ],
    });
    await expect(runAction("elevenlabs.list_voices", { pageSize: "500" })).rejects.toThrow(
      "Most results must be a whole number from 1 to 100",
    );
  });

  test("get voice returns settings and models", async () => {
    const { output, requests } = await runAction("elevenlabs.get_voice", { voiceId: "v1" }, [
      {
        body: {
          voice_id: "v1",
          name: "Sarah",
          category: "premade",
          labels: {},
          settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
          high_quality_base_model_ids: ["eleven_multilingual_v2"],
        },
      },
    ]);
    expect(requests[0]?.url).toBe("https://api.elevenlabs.io/v1/voices/v1");
    expect(output).toMatchObject({
      voiceId: "v1",
      settings: {
        stability: 0.5,
        similarityBoost: 0.75,
        style: 0,
        speed: null,
        useSpeakerBoost: true,
      },
      highQualityBaseModelIds: ["eleven_multilingual_v2"],
    });
    await expect(
      runAction("elevenlabs.get_voice", { voiceId: "nope" }, [{ status: 404 }]),
    ).rejects.toThrow("could not find");
  });

  test("list models filters by capability and search", async () => {
    const models: JsonValue = [
      {
        model_id: "eleven_multilingual_v2",
        name: "Eleven Multilingual v2",
        can_do_text_to_speech: true,
        can_do_voice_conversion: false,
        maximum_text_length_per_request: 10000,
        languages: [{ language_id: "en", name: "English" }],
      },
      {
        model_id: "eleven_voice_changer_v2",
        name: "Voice Changer v2",
        can_do_text_to_speech: false,
        can_do_voice_conversion: true,
      },
    ];
    const { output, requests } = await runAction(
      "elevenlabs.list_models",
      { kind: "text_to_speech" },
      [{ body: models }],
    );
    expect(requests[0]?.url).toBe("https://api.elevenlabs.io/v1/models");
    expect(output.count).toBe(1);
    expect((output.models as JsonValue[])[0]).toMatchObject({
      modelId: "eleven_multilingual_v2",
      maximumTextLength: 10000,
      languages: [{ code: "en", name: "English" }],
    });
    const searched = await runAction("elevenlabs.list_models", { search: "CHANGER" }, [
      { body: models },
    ]);
    expect(searched.output.count).toBe(1);
  });

  test("get subscription and the install test read the credits", async () => {
    const plan = {
      body: {
        tier: "creator",
        status: "active",
        character_count: 25000,
        character_limit: 100000,
        next_character_count_reset_unix: 1800000000,
        voice_slots_used: 2,
        voice_limit: 30,
      },
    };
    const { output, requests } = await runAction("elevenlabs.get_subscription", {}, [plan]);
    expect(requests[0]?.url).toBe("https://api.elevenlabs.io/v1/user/subscription");
    expect(output).toMatchObject({
      tier: "creator",
      characterCount: 25000,
      charactersRemaining: 75000,
      nextResetAt: "2027-01-15T08:00:00.000Z",
      voiceSlotsUsed: 2,
    });
    const install = installOf("elevenlabs", "api_key");
    const first = fakeHttp([plan]);
    expect(await install?.test?.({ values: key, http: first.http, net: noNet })).toBe(
      "Connected to ElevenLabs on the creator plan. 75,000 of 100,000 credits left.",
    );
    const scoped = fakeHttp([{ status: 403 }, { body: [] }]);
    expect(await install?.test?.({ values: key, http: scoped.http, net: noNet })).toContain(
      "cannot read the subscription",
    );
    expect(scoped.requests[1]?.url).toBe("https://api.elevenlabs.io/v1/models");
    const rejected = fakeHttp([{ status: 401 }]);
    await expect(install?.test?.({ values: key, http: rejected.http, net: noNet })).rejects.toThrow(
      "did not accept",
    );
  });

  test("a restricted key is not reported as an invalid key", async () => {
    const restricted = {
      status: 401,
      body: {
        detail: {
          status: "missing_permissions",
          message: "The API key you used is missing the permission user_read.",
        },
      },
    };
    await expect(runAction("elevenlabs.get_subscription", {}, [restricted])).rejects.toThrow(
      "ElevenLabs refused the request: The API key you used is missing the permission user_read.",
    );
    const install = installOf("elevenlabs", "api_key");
    const readsModels = fakeHttp([restricted, { body: [] }]);
    expect(await install?.test?.({ values: key, http: readsModels.http, net: noNet })).toContain(
      "cannot read the subscription",
    );
    const readsNothing = fakeHttp([restricted, restricted]);
    expect(await install?.test?.({ values: key, http: readsNothing.http, net: noNet })).toContain(
      "The key is restricted",
    );
  });

  test("a file name cannot break out of the multipart header", () => {
    const form = formDataOf([
      {
        name: "audio",
        file: { name: 'a"b\\', mimeType: "audio/wav", bytes: new Uint8Array([1]) },
      },
    ]);
    expect(textOfBytes(form.bytes)).toContain('filename="a_b_"\r\n');
  });

  test("blank timeouts fall back to the defaults", () => {
    for (const [type, seconds] of [
      ["elevenlabs.text_to_speech", 120],
      ["elevenlabs.compose_music", 300],
    ] as const) {
      expect(nodeOf(type)!.config.parse({ timeoutSeconds: "" }).timeoutSeconds).toBe(seconds);
      expect(nodeOf(type)!.config.parse({}).timeoutSeconds).toBe(seconds);
    }
  });
});
