import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const audioFields = {
  outputFormat: out.string("The codec, sample rate and bitrate of the audio.", "mp3_44100_128"),
  characterCost: out.nullable(
    out.number("The credits ElevenLabs billed, when it reported them.", 120),
  ),
  requestId: out.nullable(
    out.string(
      "The ID of the request at ElevenLabs, when it reported one.",
      "7c2f1a9be04d4b6f8e1c3d5a2b9f0e71",
    ),
  ),
};

const audioFile = out.file("The generated audio file. Other nodes such as Drive accept it.");

export const speechOutput = out.object(
  {
    audio: audioFile,
    voiceId: out.string("The voice that spoke.", "JBFqnCBsd6RMkjVDRZzb"),
    modelId: out.string("The model that made the speech.", "eleven_multilingual_v2"),
    ...audioFields,
  },
  "The spoken audio.",
);

export const soundEffectOutput = out.object(
  {
    audio: audioFile,
    modelId: out.string("The model that made the sound.", "eleven_text_to_sound_v3"),
    ...audioFields,
  },
  "The generated sound effect.",
);

export const voiceChangeOutput = out.object(
  {
    audio: audioFile,
    voiceId: out.string("The voice the audio now has.", "JBFqnCBsd6RMkjVDRZzb"),
    modelId: out.string("The model that changed the voice.", "eleven_voice_changer_v2"),
    ...audioFields,
  },
  "The audio spoken in the new voice.",
);

export const isolationOutput = out.object(
  {
    audio: out.file("The audio with only the voice left."),
    requestId: audioFields.requestId,
  },
  "The isolated voice.",
);

export const musicOutput = out.object(
  {
    audio: out.file("The song. Other nodes such as Drive accept it."),
    modelId: out.string("The model that composed the song.", "music_v1"),
    outputFormat: out.string("The format that was asked for, or auto.", "mp3_44100_128"),
    songId: out.nullable(out.string("The ID of the song at ElevenLabs.", "a1b2c3d4e5f6")),
  },
  "The composed song.",
);

export const dialogueOutput = out.object(
  {
    audio: audioFile,
    modelId: out.string("The model that made the dialogue.", "eleven_v3"),
    lines: out.number("How many lines were spoken.", 2),
    ...audioFields,
  },
  "The spoken dialogue.",
);

export const transcriptOutput = out.object(
  {
    text: out.string("The full transcript.", "Thanks for calling. How can I help you today?"),
    languageCode: out.nullable(out.string("The language that was detected or given.", "eng")),
    languageProbability: out.nullable(
      out.number("How sure the model is of the language, from 0 to 1.", 0.98),
    ),
    audioDurationSeconds: out.nullable(out.number("How long the audio is, in seconds.", 3.2)),
    transcriptionId: out.nullable(
      out.string("The ID of the transcript at ElevenLabs.", "tr_8f2c1d9a"),
    ),
    speakers: out.list(
      out.string("One speaker ID.", "speaker_0"),
      "The speakers that were told apart, when speaker detection is on.",
    ),
    words: out.list(
      out.object(
        {
          text: out.string("The word or the tagged sound.", "Thanks"),
          type: out.string("word, or audio_event for sounds like (laughter).", "word"),
          start: out.nullable(out.number("When it starts, in seconds.", 0.12)),
          end: out.nullable(out.number("When it ends, in seconds.", 0.46)),
          speakerId: out.nullable(out.string("Who said it.", "speaker_0")),
        },
        "One word.",
      ),
      "Each word with its timing. Spaces are left out.",
    ),
  },
  "The transcript of the audio.",
);

const labelsOutput = out.record("Tags such as accent, gender, age and use case.");

const voiceFields: Record<string, OutputShape> = {
  voiceId: out.string("The voice ID to use in other nodes.", "JBFqnCBsd6RMkjVDRZzb"),
  name: out.string("The voice's name.", "George"),
  category: out.nullable(
    out.string("premade, cloned, generated, professional and others.", "premade"),
  ),
  description: out.nullable(out.string("The voice's description.")),
  labels: labelsOutput,
  previewUrl: out.nullable(out.string("A link to a short sample of the voice.")),
};

export const voicesOutput = out.object(
  {
    count: out.number("How many voices are in this page.", 2),
    total: out.nullable(out.number("How many voices matched in all.", 42)),
    hasMore: out.boolean("Whether there are more voices after this page."),
    nextPageToken: out.nullable(out.string("Pass it as Page token to get the next page.")),
    voices: out.list(out.object(voiceFields, "One voice."), "The voices that matched."),
  },
  "The voices that matched.",
);

export const voiceOutput = out.object(
  {
    ...voiceFields,
    settings: out.nullable(
      out.object(
        {
          stability: out.nullable(out.number("From 0 to 1.", 0.5)),
          similarityBoost: out.nullable(out.number("From 0 to 1.", 0.75)),
          style: out.nullable(out.number("The style exaggeration.", 0)),
          speed: out.nullable(out.number("1 is normal speed.", 1)),
          useSpeakerBoost: out.nullable(out.boolean("Whether speaker boost is on.")),
        },
        "The voice's saved settings.",
      ),
    ),
    highQualityBaseModelIds: out.list(
      out.string("One model ID.", "eleven_multilingual_v2"),
      "The models this voice sounds best with.",
    ),
  },
  "The voice.",
);

export const modelsOutput = out.object(
  {
    count: out.number("How many models are in the list.", 2),
    models: out.list(
      out.object(
        {
          modelId: out.string("The model ID to use in other nodes.", "eleven_multilingual_v2"),
          name: out.string("The model's name.", "Eleven Multilingual v2"),
          description: out.nullable(out.string("What the model is good at.")),
          canDoTextToSpeech: out.boolean("Whether Text to Speech can use it."),
          canDoVoiceConversion: out.boolean("Whether Voice Changer can use it."),
          canUseStyle: out.boolean("Whether it accepts the style setting."),
          canUseSpeakerBoost: out.boolean("Whether it accepts speaker boost."),
          maximumTextLength: out.nullable(
            out.number("The most characters one request can hold.", 10000),
          ),
          tokenCostFactor: out.nullable(out.number("How many credits a character costs.", 1)),
          languages: out.list(
            out.object(
              {
                code: out.string("The language code.", "en"),
                name: out.string("The language name.", "English"),
              },
              "One language.",
            ),
            "The languages it speaks.",
          ),
        },
        "One model.",
      ),
      "The models that matched.",
    ),
  },
  "The models that matched.",
);

export const subscriptionOutput = out.object(
  {
    tier: out.string("The plan.", "creator"),
    status: out.string("active, trialing, past_due, free and others.", "active"),
    characterCount: out.number("Credits used in this period.", 31250),
    characterLimit: out.number("Credits included in this period.", 100000),
    charactersRemaining: out.number("Credits left in this period.", 68750),
    nextResetAt: out.nullable(
      out.string("When the credits reset, as an ISO date.", "2027-01-14T00:00:00.000Z"),
    ),
    canExtendCharacterLimit: out.boolean("Whether usage can go over the limit with billing."),
    voiceSlotsUsed: out.number("How many custom voices are in use.", 3),
    voiceLimit: out.number("How many custom voices the plan allows.", 30),
    professionalVoiceSlotsUsed: out.number("How many professional voice clones are in use.", 0),
    professionalVoiceLimit: out.number("How many professional voice clones the plan allows.", 1),
    currency: out.nullable(out.string("The billing currency.", "usd")),
    billingPeriod: out.nullable(out.string("How often the plan is billed.", "monthly_period")),
  },
  "The plan and how many credits are left.",
);
