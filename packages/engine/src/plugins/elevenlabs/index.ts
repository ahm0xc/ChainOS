import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { blankAsUnset } from "../blank-as-unset.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { headersOf } from "./api.ts";
import {
  apiBase,
  booleanOf,
  callElevenLabs,
  costOf,
  downloadAudio,
  formDataOf,
  isPermissionError,
  isRecord,
  maxTimeoutSeconds,
  numberOf,
  requestIdOf,
  stringOf,
} from "./api.ts";
import type { FormPart, JsonRecord } from "./api.ts";
import {
  audioFileName,
  audioOf,
  dialogueInputsOf,
  idOf,
  isBlank,
  isUrl,
  numberOptionOf,
  optionalTextOf,
  requireText,
} from "./input.ts";
import {
  dialogueOutput,
  isolationOutput,
  modelsOutput,
  musicOutput,
  soundEffectOutput,
  speechOutput,
  subscriptionOutput,
  transcriptOutput,
  voiceChangeOutput,
  voiceOutput,
  voicesOutput,
} from "./outputs.ts";
import { elevenlabsSamples } from "./samples.ts";
import { elevenlabsSetup } from "./setup.ts";

const defaultTimeoutSeconds = 120;
const maxVoicePage = 100;

const outputFormats = [
  "mp3_44100_128",
  "mp3_44100_192",
  "mp3_44100_96",
  "mp3_44100_64",
  "mp3_22050_32",
  "opus_48000_128",
  "opus_48000_64",
  "wav_44100",
  "wav_24000",
  "wav_16000",
  "pcm_44100",
  "pcm_24000",
  "pcm_16000",
  "ulaw_8000",
  "alaw_8000",
] as const;

const musicFormats = [
  "default",
  "mp3_44100_128",
  "mp3_44100_192",
  "mp3_48000_192",
  "mp3_48000_320",
  "opus_48000_128",
  "pcm_44100",
  "pcm_48000",
] as const;

const soundModels = ["eleven_text_to_sound_v3", "eleven_text_to_sound_v2"] as const;
const musicModels = ["music_v1", "music_v2", "music_v2_5"] as const;
const speakerBoosts = ["default", "on", "off"] as const;
const normalizations = ["auto", "on", "off"] as const;
const timestampKinds = ["word", "character", "none"] as const;
const yesNo = ["no", "yes"] as const;
const voiceCategories = ["any", "premade", "cloned", "generated", "professional"] as const;
const voiceTypes = ["any", "personal", "workspace", "community", "default", "saved"] as const;
const modelKinds = ["all", "text_to_speech", "voice_changer"] as const;

const formatLabels: Record<string, string> = {
  mp3_44100_128: "MP3, 44.1 kHz, 128 kbps",
  mp3_44100_192: "MP3, 44.1 kHz, 192 kbps (Creator plan and up)",
  mp3_44100_96: "MP3, 44.1 kHz, 96 kbps",
  mp3_44100_64: "MP3, 44.1 kHz, 64 kbps",
  mp3_22050_32: "MP3, 22.05 kHz, 32 kbps",
  mp3_48000_192: "MP3, 48 kHz, 192 kbps",
  mp3_48000_320: "MP3, 48 kHz, 320 kbps",
  opus_48000_128: "Opus, 48 kHz, 128 kbps",
  opus_48000_64: "Opus, 48 kHz, 64 kbps",
  wav_44100: "WAV, 44.1 kHz (Pro plan and up)",
  wav_24000: "WAV, 24 kHz",
  wav_16000: "WAV, 16 kHz",
  pcm_44100: "Raw PCM, 44.1 kHz (Pro plan and up)",
  pcm_48000: "Raw PCM, 48 kHz",
  pcm_24000: "Raw PCM, 24 kHz",
  pcm_16000: "Raw PCM, 16 kHz",
  ulaw_8000: "μ-law, 8 kHz (for Twilio)",
  alaw_8000: "A-law, 8 kHz",
  default: "Model default",
};

const options = <T extends string>(values: readonly T[], labels: Record<string, string> = {}) =>
  values.map((value) => ({ value, label: labels[value] ?? value }));

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

function timeoutConfigOf(fallback: number) {
  return blankAsUnset(z.coerce.number().min(1).max(maxTimeoutSeconds).default(fallback));
}

const timeoutConfig = timeoutConfigOf(defaultTimeoutSeconds);

const timeoutField: FieldSpec = {
  kind: "text",
  name: "timeoutSeconds",
  label: "Timeout in seconds",
  help: `How long to wait for ElevenLabs. Up to ${maxTimeoutSeconds} seconds. Long audio and songs can need a few minutes.`,
};

const voiceField: FieldSpec = {
  kind: "text",
  name: "voiceId",
  label: "Voice",
  placeholder: "JBFqnCBsd6RMkjVDRZzb",
  help: "A voice ID. Use List Voices to find one, or copy it from the voice in your ElevenLabs voice library.",
};

const audioField: FieldSpec = {
  kind: "text",
  name: "audio",
  label: "Audio",
  placeholder: "{{ nodes.drive_1.output.file }}",
  help: "An audio or video file from another node.",
};

const outputFormatField: FieldSpec = {
  kind: "select",
  name: "outputFormat",
  label: "Audio format",
  options: options(outputFormats, formatLabels),
};

const fileNameField = (placeholder: string): FieldSpec => ({
  kind: "text",
  name: "fileName",
  label: "File name",
  placeholder,
  help: "Optional. The extension follows the audio format.",
});

const languageField: FieldSpec = {
  kind: "text",
  name: "languageCode",
  label: "Language",
  placeholder: "en",
  help: "Optional. An ISO 639-1 code that forces the language. Models that cannot force a language ignore it.",
};

const seedField: FieldSpec = {
  kind: "text",
  name: "seed",
  label: "Seed",
  placeholder: "42",
  help: "Optional. The same seed and settings give similar results. Not guaranteed.",
};

function secondsOf(value: number) {
  return Math.round(value * 1000);
}

function seedOf(value: JsonValue | undefined, max = 4294967295) {
  return numberOptionOf(value, { label: "Seed", min: 0, max, integer: true });
}

function voiceSettingsOf(config: {
  stability: JsonValue;
  similarityBoost: JsonValue;
  style: JsonValue;
  speed: JsonValue;
  speakerBoost: (typeof speakerBoosts)[number];
}): JsonRecord | null {
  const settings: JsonRecord = {};
  const stability = numberOptionOf(config.stability, { label: "Stability", min: 0, max: 1 });
  const similarity = numberOptionOf(config.similarityBoost, {
    label: "Similarity",
    min: 0,
    max: 1,
  });
  const style = numberOptionOf(config.style, { label: "Style", min: 0, max: 1 });
  const speed = numberOptionOf(config.speed, { label: "Speed", min: 0.5, max: 2 });
  if (stability !== null) settings.stability = stability;
  if (similarity !== null) settings.similarity_boost = similarity;
  if (style !== null) settings.style = style;
  if (speed !== null) settings.speed = speed;
  if (config.speakerBoost !== "default") settings.use_speaker_boost = config.speakerBoost === "on";
  return Object.keys(settings).length > 0 ? settings : null;
}

function voiceSummaryOf(value: JsonValue) {
  const voice = isRecord(value) ? value : {};
  return {
    voiceId: stringOf(voice.voice_id) ?? "",
    name: stringOf(voice.name) ?? "",
    category: stringOf(voice.category),
    description: stringOf(voice.description),
    labels: isRecord(voice.labels) ? voice.labels : {},
    previewUrl: stringOf(voice.preview_url),
  };
}

function settingsOf(value: JsonValue | undefined) {
  if (!isRecord(value)) return null;
  return {
    stability: numberOf(value.stability),
    similarityBoost: numberOf(value.similarity_boost),
    style: numberOf(value.style),
    speed: numberOf(value.speed),
    useSpeakerBoost: booleanOf(value.use_speaker_boost),
  };
}

function modelOf(value: JsonValue) {
  const model = isRecord(value) ? value : {};
  const languages = Array.isArray(model.languages) ? model.languages : [];
  return {
    modelId: stringOf(model.model_id) ?? "",
    name: stringOf(model.name) ?? "",
    description: stringOf(model.description),
    canDoTextToSpeech: model.can_do_text_to_speech === true,
    canDoVoiceConversion: model.can_do_voice_conversion === true,
    canUseStyle: model.can_use_style === true,
    canUseSpeakerBoost: model.can_use_speaker_boost === true,
    maximumTextLength: numberOf(model.maximum_text_length_per_request),
    tokenCostFactor: numberOf(model.token_cost_factor),
    languages: languages.map((item) => {
      const language = isRecord(item) ? item : {};
      return {
        code: stringOf(language.language_id) ?? "",
        name: stringOf(language.name) ?? "",
      };
    }),
  };
}

function transcriptOf(body: JsonValue) {
  const root = isRecord(body) ? body : {};
  if (typeof root.text !== "string") {
    throw new Error("ElevenLabs did not return a transcript.");
  }
  const words = (Array.isArray(root.words) ? root.words : [])
    .filter((item) => isRecord(item) && item.type !== "spacing")
    .map((item) => {
      const word = isRecord(item) ? item : {};
      return {
        text: stringOf(word.text) ?? "",
        type: stringOf(word.type) ?? "word",
        start: numberOf(word.start),
        end: numberOf(word.end),
        speakerId: stringOf(word.speaker_id),
      };
    });
  const speakers = [...new Set(words.flatMap((word) => (word.speakerId ? [word.speakerId] : [])))];
  return {
    text: root.text,
    languageCode: stringOf(root.language_code),
    languageProbability: numberOf(root.language_probability),
    audioDurationSeconds: numberOf(root.audio_duration_secs),
    transcriptionId: stringOf(root.transcription_id),
    speakers,
    words,
  };
}

function subscriptionOf(body: JsonValue) {
  const plan = isRecord(body) ? body : {};
  const used = numberOf(plan.character_count) ?? 0;
  const limit = numberOf(plan.character_limit) ?? 0;
  const reset = numberOf(plan.next_character_count_reset_unix);
  return {
    tier: stringOf(plan.tier) ?? "",
    status: stringOf(plan.status) ?? "",
    characterCount: used,
    characterLimit: limit,
    charactersRemaining: Math.max(limit - used, 0),
    nextResetAt: reset !== null ? new Date(reset * 1000).toISOString() : null,
    canExtendCharacterLimit: plan.can_extend_character_limit === true,
    voiceSlotsUsed: numberOf(plan.voice_slots_used) ?? 0,
    voiceLimit: numberOf(plan.voice_limit) ?? 0,
    professionalVoiceSlotsUsed: numberOf(plan.professional_voice_slots_used) ?? 0,
    professionalVoiceLimit: numberOf(plan.professional_voice_limit) ?? 0,
    currency: stringOf(plan.currency),
    billingPeriod: stringOf(plan.billing_period),
  };
}

async function connectionMessage(http: PluginHttp, values: InstallValues) {
  try {
    const plan = subscriptionOf(
      await callElevenLabs({ http, values, request: { url: `${apiBase}/v1/user/subscription` } }),
    );
    const tier = plan.tier ? ` on the ${plan.tier} plan` : "";
    return `Connected to ElevenLabs${tier}. ${plan.charactersRemaining.toLocaleString("en-US")} of ${plan.characterLimit.toLocaleString("en-US")} credits left.`;
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith("ElevenLabs refused")) throw error;
    try {
      await callElevenLabs({ http, values, request: { url: `${apiBase}/v1/models` } });
    } catch (modelsError) {
      if (!isPermissionError(modelsError)) throw modelsError;
      return "Connected to ElevenLabs. The key is restricted, so only the actions its permissions cover will work.";
    }
    return "Connected to ElevenLabs. The key cannot read the subscription, so Get Subscription will not work with it.";
  }
}

export const elevenlabsPlugin = definePlugin({
  id: "elevenlabs",
  name: "ElevenLabs",
  description:
    "Turn text into lifelike speech, transcribe audio, and make sound effects and music.",
  icon: "Microphone",
  hosts: ["api.elevenlabs.io"],
  http: { maxTimeoutMs: maxTimeoutSeconds * 1000 },
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: headersOf(values) }),
      label: "ElevenLabs API key",
      description:
        "Turn text into speech, transcribe audio and make sound effects and music. Billed to your ElevenLabs credits.",
      setupGuide: "/plugins/elevenlabs/#set-up",
      setup: elevenlabsSetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key", placeholder: "sk_..." }],
      test: ({ values, http }) => connectionMessage(http, values),
    },
  },
  actions: {
    text_to_speech: {
      label: "Text to Speech",
      description: "Speak text aloud in a voice of your choice and get an audio file.",
      keyPrefix: "speech",
      install: "api_key",
      docs: {
        result:
          "{ audio, voiceId, modelId, outputFormat, characterCost, requestId }. audio is a file that other nodes such as Drive accept.",
      },
      output: speechOutput,
      sample: elevenlabsSamples.text_to_speech,
      config: z.object({
        voiceId: z.json().default(""),
        text: z.json().default(""),
        modelId: z.json().default("eleven_multilingual_v2"),
        languageCode: z.json().default(""),
        outputFormat: z.enum(outputFormats).default("mp3_44100_128"),
        stability: z.json().default(""),
        similarityBoost: z.json().default(""),
        style: z.json().default(""),
        speed: z.json().default(""),
        speakerBoost: z.enum(speakerBoosts).default("default"),
        textNormalization: z.enum(normalizations).default("auto"),
        seed: z.json().default(""),
        previousText: z.json().default(""),
        nextText: z.json().default(""),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        voiceField,
        {
          kind: "textarea",
          name: "text",
          label: "Text",
          rows: 6,
          placeholder: "Hi {{ trigger.body.name }}, your order has shipped.",
        },
        {
          kind: "text",
          name: "modelId",
          label: "Model",
          placeholder: "eleven_multilingual_v2",
          help: "A model ID such as eleven_multilingual_v2, eleven_v3 or eleven_flash_v2_5. Use List Models to see them all.",
        },
        languageField,
        outputFormatField,
        {
          kind: "text",
          name: "stability",
          label: "Stability",
          placeholder: "0.5",
          help: "Optional. From 0 for a more varied delivery to 1 for a steadier one. Empty keeps the voice's setting.",
        },
        {
          kind: "text",
          name: "similarityBoost",
          label: "Similarity",
          placeholder: "0.75",
          help: "Optional. From 0 to 1. How closely the speech should match the original voice.",
        },
        {
          kind: "text",
          name: "style",
          label: "Style exaggeration",
          placeholder: "0",
          help: "Optional. From 0 to 1. Higher values amplify the speaker's style but add latency.",
        },
        {
          kind: "text",
          name: "speed",
          label: "Speed",
          placeholder: "1.0",
          help: "Optional. 1 is normal speed. Lower is slower, higher is faster.",
        },
        {
          kind: "select",
          name: "speakerBoost",
          label: "Speaker boost",
          options: [
            { value: "default", label: "Voice default" },
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ],
        },
        {
          kind: "select",
          name: "textNormalization",
          label: "Spell out numbers and dates",
          options: [
            { value: "auto", label: "Automatic" },
            { value: "on", label: "Always" },
            { value: "off", label: "Never" },
          ],
        },
        seedField,
        {
          kind: "textarea",
          name: "previousText",
          label: "Text before",
          rows: 2,
          help: "Optional. The text that comes before, so clips joined together flow naturally.",
        },
        {
          kind: "textarea",
          name: "nextText",
          label: "Text after",
          rows: 2,
          help: "Optional. The text that comes after.",
        },
        fileNameField("speech"),
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.voiceId)) return "Enter a voice.";
        return isBlank(config.text) ? "Enter the text to speak." : null;
      },
      run: async ({ config, installed, http }) => {
        const voiceId = idOf(config.voiceId, "voice ID");
        const text = requireText(config.text, "Enter the text to speak.");
        const modelId = optionalTextOf(config.modelId) ?? "eleven_multilingual_v2";
        const languageCode = optionalTextOf(config.languageCode);
        const settings = voiceSettingsOf(config);
        const seed = seedOf(config.seed);
        const previousText = optionalTextOf(config.previousText);
        const nextText = optionalTextOf(config.nextText);
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "speech", config.outputFormat),
          request: {
            method: "POST",
            url: `${apiBase}/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
            query: { output_format: config.outputFormat },
            json: {
              text,
              model_id: modelId,
              ...(languageCode ? { language_code: languageCode } : {}),
              ...(settings ? { voice_settings: settings } : {}),
              ...(seed !== null ? { seed } : {}),
              ...(previousText ? { previous_text: previousText } : {}),
              ...(nextText ? { next_text: nextText } : {}),
              ...(config.textNormalization !== "auto"
                ? { apply_text_normalization: config.textNormalization }
                : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return {
          output: {
            audio: file,
            voiceId,
            modelId,
            outputFormat: config.outputFormat,
            characterCost: costOf(headers),
            requestId: requestIdOf(headers),
          },
        };
      },
    },
    speech_to_text: {
      label: "Speech to Text",
      description: "Transcribe an audio or video file, or a link to one, into text.",
      keyPrefix: "transcript",
      install: "api_key",
      docs: {
        result:
          "{ text, languageCode, languageProbability, audioDurationSeconds, transcriptionId, speakers, words }. text is the full transcript. words lists each word with start and end in seconds and its speakerId when speaker detection is on.",
      },
      output: transcriptOutput,
      sample: elevenlabsSamples.speech_to_text,
      config: z.object({
        audio: z.json().default(""),
        modelId: z.json().default("scribe_v3"),
        languageCode: z.json().default(""),
        diarize: z.enum(yesNo).default("no"),
        numSpeakers: z.json().default(""),
        tagAudioEvents: z.enum(yesNo).default("yes"),
        removeFillers: z.enum(yesNo).default("no"),
        timestamps: z.enum(timestampKinds).default("word"),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...audioField,
          help: "An audio or video file from another node, or a link to one. Links can be hosted files or YouTube and TikTok videos.",
        },
        {
          kind: "text",
          name: "modelId",
          label: "Model",
          placeholder: "scribe_v3",
          help: "scribe_v3 is the most accurate. scribe_v2_medical is tuned for clinical audio.",
        },
        {
          ...languageField,
          help: "Optional. An ISO 639-1 or 639-3 code. Leave empty to detect the language.",
        },
        {
          kind: "select",
          name: "diarize",
          label: "Tell speakers apart",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "numSpeakers",
          label: "Most speakers",
          placeholder: "2",
          help: "Optional. From 1 to 32. Helps the model tell speakers apart.",
          showWhen: { field: "diarize", equals: ["yes"] },
        },
        {
          kind: "select",
          name: "tagAudioEvents",
          label: "Tag sounds like (laughter)",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "removeFillers",
          label: "Leave out filler words",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "timestamps",
          label: "Timestamps",
          options: [
            { value: "word", label: "Per word" },
            { value: "character", label: "Per character" },
            { value: "none", label: "None" },
          ],
        },
        timeoutField,
      ],
      validate: (config) => (isBlank(config.audio) ? "Choose the audio to transcribe." : null),
      run: async ({ config, installed, http, limits, files }) => {
        const modelId = optionalTextOf(config.modelId) ?? "scribe_v3";
        const languageCode = optionalTextOf(config.languageCode);
        const numSpeakers =
          config.diarize === "yes"
            ? numberOptionOf(config.numSpeakers, {
                label: "Most speakers",
                min: 1,
                max: 32,
                integer: true,
              })
            : null;
        const source: FormPart = isUrl(config.audio)
          ? { name: "source_url", value: config.audio.trim() }
          : { name: "file", file: await audioOf(config.audio, limits, files) };
        const form = formDataOf([
          { name: "model_id", value: modelId },
          source,
          ...(languageCode ? [{ name: "language_code", value: languageCode }] : []),
          { name: "diarize", value: String(config.diarize === "yes") },
          ...(numSpeakers !== null ? [{ name: "num_speakers", value: String(numSpeakers) }] : []),
          { name: "tag_audio_events", value: String(config.tagAudioEvents === "yes") },
          ...(config.removeFillers === "yes" ? [{ name: "no_verbatim", value: "true" }] : []),
          { name: "timestamps_granularity", value: config.timestamps },
        ]);
        const body = await callElevenLabs({
          http,
          values: installed,
          request: {
            method: "POST",
            url: `${apiBase}/v1/speech-to-text`,
            headers: { "Content-Type": form.contentType },
            bodyBytes: form.bytes,
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return { output: transcriptOf(body) };
      },
    },
    generate_sound_effect: {
      label: "Generate Sound Effect",
      description: "Describe a sound and get an audio file of it.",
      keyPrefix: "sound",
      install: "api_key",
      docs: {
        result:
          "{ audio, modelId, outputFormat, characterCost, requestId }. audio is a file that other nodes such as Drive accept.",
      },
      output: soundEffectOutput,
      sample: elevenlabsSamples.generate_sound_effect,
      config: z.object({
        text: z.json().default(""),
        durationSeconds: z.json().default(""),
        promptInfluence: z.json().default(""),
        loop: z.enum(yesNo).default("no"),
        modelId: z.enum(soundModels).default("eleven_text_to_sound_v3"),
        outputFormat: z.enum(outputFormats).default("mp3_44100_128"),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          kind: "textarea",
          name: "text",
          label: "Description",
          rows: 4,
          placeholder: "Heavy rain on a tin roof with distant thunder",
        },
        {
          kind: "text",
          name: "durationSeconds",
          label: "Length in seconds",
          placeholder: "5",
          help: "Optional. From 0.5 to 30. Leave empty to let the model choose.",
        },
        {
          kind: "text",
          name: "promptInfluence",
          label: "Prompt influence",
          placeholder: "0.3",
          help: "Optional. From 0 to 1. Higher follows the description more closely with less variety.",
        },
        { kind: "select", name: "loop", label: "Loop smoothly", options: yesNoOptions },
        {
          kind: "select",
          name: "modelId",
          label: "Model",
          options: [
            { value: "eleven_text_to_sound_v3", label: "Sound Effects v3" },
            { value: "eleven_text_to_sound_v2", label: "Sound Effects v2 (deprecated)" },
          ],
        },
        outputFormatField,
        fileNameField("sound-effect"),
        timeoutField,
      ],
      validate: (config) => (isBlank(config.text) ? "Describe the sound." : null),
      run: async ({ config, installed, http }) => {
        const text = requireText(config.text, "Describe the sound.");
        const duration = numberOptionOf(config.durationSeconds, {
          label: "Length in seconds",
          min: 0.5,
          max: 30,
        });
        const influence = numberOptionOf(config.promptInfluence, {
          label: "Prompt influence",
          min: 0,
          max: 1,
        });
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "sound-effect", config.outputFormat),
          request: {
            method: "POST",
            url: `${apiBase}/v1/sound-generation`,
            query: { output_format: config.outputFormat },
            json: {
              text,
              model_id: config.modelId,
              loop: config.loop === "yes",
              ...(duration !== null ? { duration_seconds: duration } : {}),
              ...(influence !== null ? { prompt_influence: influence } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return {
          output: {
            audio: file,
            modelId: config.modelId,
            outputFormat: config.outputFormat,
            characterCost: costOf(headers),
            requestId: requestIdOf(headers),
          },
        };
      },
    },
    change_voice: {
      label: "Voice Changer",
      description: "Make recorded speech sound like another voice, keeping its timing and emotion.",
      keyPrefix: "voice_change",
      install: "api_key",
      docs: {
        result:
          "{ audio, voiceId, modelId, outputFormat, characterCost, requestId }. audio is a file that other nodes such as Drive accept.",
      },
      output: voiceChangeOutput,
      sample: elevenlabsSamples.change_voice,
      config: z.object({
        audio: z.json().default(""),
        voiceId: z.json().default(""),
        modelId: z.json().default("eleven_voice_changer_v2"),
        removeBackgroundNoise: z.enum(yesNo).default("no"),
        outputFormat: z.enum(outputFormats).default("mp3_44100_128"),
        seed: z.json().default(""),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        audioField,
        { ...voiceField, label: "New voice" },
        {
          kind: "text",
          name: "modelId",
          label: "Model",
          placeholder: "eleven_voice_changer_v2",
          help: "eleven_voice_changer_v2 works in many languages. The older eleven_multilingual_sts_v2 and eleven_english_sts_v2 also work.",
        },
        {
          kind: "select",
          name: "removeBackgroundNoise",
          label: "Remove background noise",
          options: yesNoOptions,
        },
        outputFormatField,
        seedField,
        fileNameField("changed-voice"),
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.audio)) return "Choose the audio to change.";
        return isBlank(config.voiceId) ? "Enter a voice." : null;
      },
      run: async ({ config, installed, http, limits, files }) => {
        const voiceId = idOf(config.voiceId, "voice ID");
        const modelId = optionalTextOf(config.modelId) ?? "eleven_voice_changer_v2";
        const seed = seedOf(config.seed);
        const audio = await audioOf(config.audio, limits, files);
        const form = formDataOf([
          { name: "audio", file: audio },
          { name: "model_id", value: modelId },
          {
            name: "remove_background_noise",
            value: String(config.removeBackgroundNoise === "yes"),
          },
          ...(seed !== null ? [{ name: "seed", value: String(seed) }] : []),
        ]);
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "changed-voice", config.outputFormat),
          request: {
            method: "POST",
            url: `${apiBase}/v1/voice-changer/${encodeURIComponent(voiceId)}`,
            query: { output_format: config.outputFormat },
            headers: { "Content-Type": form.contentType },
            bodyBytes: form.bytes,
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return {
          output: {
            audio: file,
            voiceId,
            modelId,
            outputFormat: config.outputFormat,
            characterCost: costOf(headers),
            requestId: requestIdOf(headers),
          },
        };
      },
    },
    isolate_voice: {
      label: "Voice Isolator",
      description: "Remove background noise and music so only the voice is left.",
      keyPrefix: "isolated",
      install: "api_key",
      docs: {
        result: "{ audio, requestId }. audio is an MP3 file with only the voice left.",
      },
      output: isolationOutput,
      sample: elevenlabsSamples.isolate_voice,
      config: z.object({
        audio: z.json().default(""),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [audioField, fileNameField("isolated-voice"), timeoutField],
      validate: (config) => (isBlank(config.audio) ? "Choose the audio to clean up." : null),
      run: async ({ config, installed, http, limits, files }) => {
        const audio = await audioOf(config.audio, limits, files);
        const form = formDataOf([{ name: "audio", file: audio }]);
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "isolated-voice", "mp3"),
          request: {
            method: "POST",
            url: `${apiBase}/v1/audio-isolation`,
            headers: { "Content-Type": form.contentType },
            bodyBytes: form.bytes,
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return { output: { audio: file, requestId: requestIdOf(headers) } };
      },
    },
    compose_music: {
      label: "Compose Music",
      description: "Describe a song and get an audio file of it.",
      keyPrefix: "music",
      install: "api_key",
      docs: {
        result:
          "{ audio, modelId, outputFormat, songId }. audio is a file that other nodes such as Drive accept.",
      },
      output: musicOutput,
      sample: elevenlabsSamples.compose_music,
      config: z.object({
        prompt: z.json().default(""),
        lengthSeconds: z.json().default(""),
        forceInstrumental: z.enum(yesNo).default("no"),
        modelId: z.enum(musicModels).default("music_v1"),
        outputFormat: z.enum(musicFormats).default("default"),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfigOf(300),
      }),
      fields: [
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 5,
          placeholder: "An upbeat lo-fi hip hop track with warm piano, 90 bpm",
        },
        {
          kind: "text",
          name: "lengthSeconds",
          label: "Length in seconds",
          placeholder: "30",
          help: "Optional. From 3 to 600. Leave empty to let the model choose. Long songs can exceed the file size limit.",
        },
        {
          kind: "select",
          name: "forceInstrumental",
          label: "Instrumental only",
          options: yesNoOptions,
        },
        { kind: "select", name: "modelId", label: "Model", options: options(musicModels) },
        {
          kind: "select",
          name: "outputFormat",
          label: "Audio format",
          options: options(musicFormats, formatLabels),
        },
        fileNameField("song"),
        { ...timeoutField, help: `${timeoutField.help} Songs often take a minute or more.` },
      ],
      validate: (config) => (isBlank(config.prompt) ? "Describe the song." : null),
      run: async ({ config, installed, http }) => {
        const prompt = requireText(config.prompt, "Describe the song.");
        const length = numberOptionOf(config.lengthSeconds, {
          label: "Length in seconds",
          min: 3,
          max: 600,
        });
        const format = config.outputFormat === "default" ? null : config.outputFormat;
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "song", format ?? "mp3"),
          request: {
            method: "POST",
            url: `${apiBase}/v1/music`,
            query: format ? { output_format: format } : {},
            json: {
              prompt,
              model_id: config.modelId,
              force_instrumental: config.forceInstrumental === "yes",
              ...(length !== null ? { music_length_ms: Math.round(length * 1000) } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return {
          output: {
            audio: file,
            modelId: config.modelId,
            outputFormat: format ?? "auto",
            songId: headers["song-id"] ?? null,
          },
        };
      },
    },
    text_to_dialogue: {
      label: "Text to Dialogue",
      description: "Turn lines spoken by several voices into one audio file of a conversation.",
      keyPrefix: "dialogue",
      install: "api_key",
      docs: {
        result:
          "{ audio, modelId, lines, outputFormat, characterCost, requestId }. audio is a file that other nodes such as Drive accept.",
      },
      output: dialogueOutput,
      sample: elevenlabsSamples.text_to_dialogue,
      config: z.object({
        lines: z.json().default(""),
        modelId: z.json().default("eleven_v3"),
        languageCode: z.json().default(""),
        stability: z.json().default(""),
        outputFormat: z.enum(outputFormats).default("mp3_44100_128"),
        seed: z.json().default(""),
        fileName: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          kind: "code",
          language: "json",
          name: "lines",
          label: "Lines",
          placeholder:
            '[\n  { "text": "[cheerfully] Hello, how are you?", "voiceId": "JBFqnCBsd6RMkjVDRZzb" },\n  { "text": "Great, thanks!", "voiceId": "EXAVITQu4vr4xnSDxMaL" }\n]',
          help: "A list of lines in order, each with text and a voiceId. Up to 10 different voices.",
        },
        {
          kind: "text",
          name: "modelId",
          label: "Model",
          placeholder: "eleven_v3",
          help: "A model that supports dialogue, such as eleven_v3.",
        },
        languageField,
        {
          kind: "text",
          name: "stability",
          label: "Stability",
          placeholder: "0.5",
          help: "Optional. From 0 for a more varied delivery to 1 for a steadier one.",
        },
        outputFormatField,
        seedField,
        fileNameField("dialogue"),
        timeoutField,
      ],
      validate: (config) => (isBlank(config.lines) ? "Enter the lines of the dialogue." : null),
      run: async ({ config, installed, http }) => {
        const inputs = dialogueInputsOf(config.lines);
        const modelId = optionalTextOf(config.modelId) ?? "eleven_v3";
        const languageCode = optionalTextOf(config.languageCode);
        const stability = numberOptionOf(config.stability, { label: "Stability", min: 0, max: 1 });
        const seed = seedOf(config.seed);
        const { file, headers } = await downloadAudio({
          http,
          values: installed,
          name: audioFileName(config.fileName, "dialogue", config.outputFormat),
          request: {
            method: "POST",
            url: `${apiBase}/v1/text-to-dialogue`,
            query: { output_format: config.outputFormat },
            json: {
              inputs,
              model_id: modelId,
              ...(languageCode ? { language_code: languageCode } : {}),
              ...(stability !== null ? { settings: { stability } } : {}),
              ...(seed !== null ? { seed } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return {
          output: {
            audio: file,
            modelId,
            lines: inputs.length,
            outputFormat: config.outputFormat,
            characterCost: costOf(headers),
            requestId: requestIdOf(headers),
          },
        };
      },
    },
    list_voices: {
      label: "List Voices",
      description: "Find the voices in your account and their IDs.",
      keyPrefix: "voices",
      install: "api_key",
      docs: {
        result:
          "{ count, total, hasMore, nextPageToken, voices }. Each voice is { voiceId, name, category, description, labels, previewUrl }. Use a voiceId in Text to Speech or Voice Changer.",
      },
      output: voicesOutput,
      sample: elevenlabsSamples.list_voices,
      config: z.object({
        search: z.json().default(""),
        category: z.enum(voiceCategories).default("any"),
        voiceType: z.enum(voiceTypes).default("any"),
        pageSize: z.json().default("50"),
        pageToken: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "narrator",
          help: "Optional. Matches the name, description, labels and category.",
        },
        {
          kind: "select",
          name: "category",
          label: "Category",
          options: options(voiceCategories, { any: "Any" }),
        },
        {
          kind: "select",
          name: "voiceType",
          label: "Voice type",
          options: [
            { value: "any", label: "Any" },
            { value: "personal", label: "My voices" },
            { value: "workspace", label: "Shared in the workspace" },
            { value: "community", label: "Added from the voice library" },
            { value: "default", label: "ElevenLabs defaults" },
            { value: "saved", label: "Saved" },
          ],
        },
        {
          kind: "text",
          name: "pageSize",
          label: "Most results",
          help: `From 1 to ${maxVoicePage}.`,
        },
        {
          kind: "text",
          name: "pageToken",
          label: "Page token",
          help: "Optional. The nextPageToken of an earlier run, to get the next page.",
        },
      ],
      run: async ({ config, installed, http }) => {
        const pageSize =
          numberOptionOf(config.pageSize, {
            label: "Most results",
            min: 1,
            max: maxVoicePage,
            integer: true,
          }) ?? 50;
        const search = optionalTextOf(config.search);
        const pageToken = optionalTextOf(config.pageToken);
        const body = await callElevenLabs({
          http,
          values: installed,
          request: {
            url: `${apiBase}/v2/voices`,
            query: {
              page_size: String(pageSize),
              include_total_count: "true",
              ...(search ? { search } : {}),
              ...(pageToken ? { next_page_token: pageToken } : {}),
              ...(config.category !== "any" ? { category: config.category } : {}),
              ...(config.voiceType !== "any" ? { voice_type: config.voiceType } : {}),
            },
            timeoutMs: 60_000,
          },
        });
        const root = isRecord(body) ? body : {};
        const voices = (Array.isArray(root.voices) ? root.voices : []).map(voiceSummaryOf);
        return {
          output: {
            count: voices.length,
            total: numberOf(root.total_count),
            hasMore: root.has_more === true,
            nextPageToken: stringOf(root.next_page_token),
            voices,
          },
        };
      },
    },
    get_voice: {
      label: "Get Voice",
      description: "Look up one voice with its labels and saved settings.",
      keyPrefix: "voice",
      install: "api_key",
      docs: {
        result:
          "{ voiceId, name, category, description, labels, previewUrl, settings, highQualityBaseModelIds }. settings holds stability, similarityBoost, style, speed and useSpeakerBoost.",
      },
      output: voiceOutput,
      sample: elevenlabsSamples.get_voice,
      config: z.object({ voiceId: z.json().default("") }),
      fields: [voiceField],
      validate: (config) => (isBlank(config.voiceId) ? "Enter a voice." : null),
      run: async ({ config, installed, http }) => {
        const voiceId = idOf(config.voiceId, "voice ID");
        const body = await callElevenLabs({
          http,
          values: installed,
          request: { url: `${apiBase}/v1/voices/${encodeURIComponent(voiceId)}` },
        });
        const voice = isRecord(body) ? body : {};
        return {
          output: {
            ...voiceSummaryOf(voice),
            settings: settingsOf(voice.settings),
            highQualityBaseModelIds: Array.isArray(voice.high_quality_base_model_ids)
              ? voice.high_quality_base_model_ids.filter((id) => typeof id === "string")
              : [],
          },
        };
      },
    },
    list_models: {
      label: "List Models",
      description: "See the speech models, what they can do and the languages they speak.",
      keyPrefix: "models",
      install: "api_key",
      docs: {
        result:
          "{ count, models }. Each model is { modelId, name, description, canDoTextToSpeech, canDoVoiceConversion, canUseStyle, canUseSpeakerBoost, maximumTextLength, tokenCostFactor, languages }.",
      },
      output: modelsOutput,
      sample: elevenlabsSamples.list_models,
      config: z.object({
        kind: z.enum(modelKinds).default("all"),
        search: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "kind",
          label: "Models for",
          options: [
            { value: "all", label: "Anything" },
            { value: "text_to_speech", label: "Text to Speech" },
            { value: "voice_changer", label: "Voice Changer" },
          ],
        },
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "flash",
          help: "Optional. Keeps models whose ID or name contains this text.",
        },
      ],
      run: async ({ config, installed, http }) => {
        const body = await callElevenLabs({
          http,
          values: installed,
          request: { url: `${apiBase}/v1/models`, timeoutMs: 60_000 },
        });
        const search = textOf(config.search).trim().toLowerCase();
        const models = (Array.isArray(body) ? body : []).map(modelOf).filter((model) => {
          if (config.kind === "text_to_speech" && !model.canDoTextToSpeech) return false;
          if (config.kind === "voice_changer" && !model.canDoVoiceConversion) return false;
          return !search || `${model.modelId} ${model.name}`.toLowerCase().includes(search);
        });
        return { output: { count: models.length, models } };
      },
    },
    get_subscription: {
      label: "Get Subscription",
      description: "Check the plan and how many credits are used and left.",
      keyPrefix: "subscription",
      install: "api_key",
      docs: {
        result:
          "{ tier, status, characterCount, characterLimit, charactersRemaining, nextResetAt, ... }. ElevenLabs counts credits as characters. nextResetAt is when the credits reset, as an ISO date.",
      },
      output: subscriptionOutput,
      sample: elevenlabsSamples.get_subscription,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http }) => {
        const body = await callElevenLabs({
          http,
          values: installed,
          request: { url: `${apiBase}/v1/user/subscription` },
        });
        return { output: subscriptionOf(body) };
      },
    },
  },
});
