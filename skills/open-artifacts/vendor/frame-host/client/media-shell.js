"use strict";
(() => {
  // packages/protocol/src/sample.ts
  var SAMPLE_MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
  var SAMPLE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
  var SAMPLE_IMAGES_MAX_TOTAL_BYTES = 5 * 1024 * 1024;
  var SAMPLE_IMAGE_MEDIA_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  var SAMPLE_MAX_RUNNING = 2;
  var SAMPLE_MAX_WAITING = 4;
  var SAMPLE_MAX_QUEUED_BEFORE_START = SAMPLE_MAX_RUNNING + SAMPLE_MAX_WAITING;
  var MODEL_TIERS = Object.freeze(["quick", "default", "complex"]);
  var SAMPLE_EFFORTS = Object.freeze(["low", "medium", "high"]);
  var MODEL_EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
  var SAMPLE_ERROR_CODES = Object.freeze([
    /** The page's signal aborted. */
    "cancelled",
    /** A malformed call: nothing was sent. */
    "invalid_request",
    /** Over {@link SAMPLE_MAX_PROMPT_BYTES}, or the rounds outgrew what the model reads at once. */
    "prompt_too_large",
    /** The arguments could not be prepared (read like `invalid_request`). */
    "transform_error",
    /** Over {@link SAMPLE_MAX_QUEUED_BEFORE_START} calls waiting while the page side of `sample` loads. */
    "queue_overflow",
    /** The person has not allowed this artifact to use a model, or declined. */
    "not_granted",
    /** No model can be used for this person at all. */
    "sampling_disabled",
    /** The artifact no longer declares `sample`. */
    "not_declared",
    /** Granted, but this view cannot use it (a snapshot, a read-only view, no outer Shell on a site). */
    "capability_disabled",
    /** The method is not in the runtime serving this view. */
    "capability_removed",
    /** The view cannot send images, or the page does not declare them. */
    "images_unavailable",
    /** The source cannot run page tools. */
    "tools_unavailable",
    /** The call asks to search the web and the page does not declare it, or the source refused the search. */
    "web_search_unavailable",
    /** Too many calls at once or this hour, or the source's own rate limit. */
    "rate_limited",
    /** The source refused the key: the person must fix it in the model settings. */
    "session_expired",
    /** An image was of the wrong type, undecodable, or too large. */
    "image_rejected",
    /** The model declined; any partial answer is withdrawn (no `text`). */
    "refused",
    /** The model wrote no text. */
    "empty_completion",
    /** `json` only: the reply held no JSON value, or was cut short; `text` is the raw reply. */
    "invalid_json",
    /** Anything else: a service or connection failure, before or during the answer. */
    "upstream_error"
  ]);
  var SAMPLE_METHODS = Object.freeze({
    sample: "sample",
    toolResults: "toolResults",
    cancelCall: "cancelCall",
    imagesRefused: "imagesRefused",
    state: "state",
    request: "request",
    manage: "manage"
  });
  var FRAME_SAMPLE_ROUTES = Object.freeze({
    /** `POST` {@link FrameSampleRequest}: start a call; the answer is an NDJSON stream of {@link SampleStreamEvent}s. */
    call: "/api/frame/sample",
    /** `POST` {@link FrameSampleToolRequest}: hand back one round's tool results; answers `{ok: true}`. */
    tool: "/api/frame/sample/tool",
    /** `GET`: this view's {@link SampleLimits}. */
    limits: "/api/frame/sample/limits",
    /** `GET ?client=`: {@link FrameSampleState}, whether a call would be asked about; read only, never a dialog. */
    state: "/api/frame/sample/state"
  });
  var MODEL_PROVIDER_KINDS = Object.freeze(["openai", "anthropic", "gemini"]);
  var DEFAULT_MODEL_BASE_URLS = Object.freeze({
    openai: "https://api.openai.com/v1",
    anthropic: "https://api.anthropic.com",
    gemini: "https://generativelanguage.googleapis.com"
  });
  var DEFAULT_ANTHROPIC_MODELS = Object.freeze({ quick: "claude-haiku-5-5", default: "claude-sonnet-5-5", complex: "claude-opus-5-5" });
  var SAMPLE_LIBRARY_ROUTES = Object.freeze({
    /** `GET` → {@link ModelsListResponse}. */
    modelsList: "models.list",
    /** `POST` {@link ModelsSetRequest}. */
    modelsSet: "models.set",
    /** `GET` → {@link ModelsCatalogResponse}. */
    modelsCatalog: "models.catalog",
    /** `POST` {@link ModelsRemoveRequest}. */
    modelsRemove: "models.remove",
    /** `POST` {@link ModelsTestRequest} → {@link ModelsTestResult}. */
    modelsTest: "models.test",
    /** `GET` → {@link GrantsListResponse}. */
    grantsList: "grants.list",
    /** `POST` {@link GrantsAnswerRequest}. */
    grantsAnswer: "grants.answer",
    /** `POST` {@link GrantsRevokeRequest}. */
    grantsRevoke: "grants.revoke",
    /** `POST` {@link GrantsDevicesRequest}. */
    grantsDevices: "grants.devices",
    /** `GET` → {@link UsageSummaryResponse}. */
    usageSummary: "usage.summary"
  });
  var utf8 = new TextEncoder();

  // packages/protocol/src/media-kinds.ts
  var MEDIA_MAX_CLIPS = 4;
  var MEDIA_MAX_MUSIC_SECONDS = 600;
  var MEDIA_MAX_SFX_SECONDS = 30;
  var MEDIA_MAX_VIDEO_SECONDS = 60;
  var MEDIA_MAX_VIDEO_REFERENCES = 4;
  var MEDIA_MAX_CLIP_PROMPT_CHARS = 4e3;
  var MEDIA_KIND_DEFAULT_LIMITS = Object.freeze({
    speech: 30,
    transcript: 30,
    image: 30,
    music: 10,
    sfx: 30,
    video: 4
  });
  var MEDIA_BACKGROUND_KINDS = Object.freeze(["video"]);
  var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  var isText = (value, max) => typeof value === "string" && value.trim() !== "" && value.length <= max;
  var BLOB_REF = /^\/_blob\/[0-9a-f]{32}$/;
  var isFileRef = (value) => typeof value === "string" && (BLOB_REF.test(value) || value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\"));
  var seconds = (value, max) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;
  var countOk = (value, max) => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
  function mediaClipRequestProblem(value) {
    const kind = value.kind;
    const what = kind === "music" ? "the music" : kind === "sfx" ? "the sound" : "the clip";
    if (!isText(value.prompt, MEDIA_MAX_CLIP_PROMPT_CHARS)) return `prompt: ${what}, at most ${MEDIA_MAX_CLIP_PROMPT_CHARS} characters.`;
    const most = kind === "music" ? MEDIA_MAX_MUSIC_SECONDS : kind === "sfx" ? MEDIA_MAX_SFX_SECONDS : MEDIA_MAX_VIDEO_SECONDS;
    if (value.seconds !== void 0 && !seconds(value.seconds, most)) return `seconds: more than 0, at most ${most}.`;
    if (kind === "music" || kind === "sfx") {
      if (value.count !== void 0 && !countOk(value.count, MEDIA_MAX_CLIPS)) return `count: 1 to ${MEDIA_MAX_CLIPS}.`;
      if (kind === "music" && value.instrumental !== void 0 && typeof value.instrumental !== "boolean") return "instrumental: true or false.";
      if (kind === "sfx" && value.loop !== void 0 && typeof value.loop !== "boolean") return "loop: true or false.";
      return null;
    }
    if (value.aspect !== void 0 && !(typeof value.aspect === "string" && /^\d{1,2}:\d{1,2}$/.test(value.aspect))) return "aspect: width:height, such as 16:9.";
    if (value.size !== void 0) {
      const size = value.size;
      const side = (n) => typeof n === "number" && Number.isInteger(n) && n >= 16 && n <= 8192;
      if (!isRecord(size) || !side(size.w) || !side(size.h)) return "size: {w, h}, whole pixels from 16 to 8192.";
    }
    if (value.firstFrame !== void 0 && !isFileRef(value.firstFrame)) return "firstFrame: the picture it starts on, an upload of the artifact (/_blob/<id>) or an absolute path.";
    if (value.references !== void 0) {
      if (!Array.isArray(value.references) || value.references.length > MEDIA_MAX_VIDEO_REFERENCES || value.references.some((r) => !isFileRef(r))) {
        return `references: at most ${MEDIA_MAX_VIDEO_REFERENCES} pictures, each an upload of the artifact (/_blob/<id>) or an absolute path.`;
      }
    }
    if (value.audio !== void 0 && typeof value.audio !== "boolean") return "audio: true or false.";
    if (value.quality !== void 0 && !["draft", "standard", "high"].includes(value.quality)) return "quality: draft, standard or high.";
    return null;
  }
  function pageClipRequestProblem(request) {
    if (request.kind !== "video") return null;
    if (request.firstFrame !== void 0 && !BLOB_REF.test(request.firstFrame)) return "firstFrame: an upload of the artifact (/_blob/<id>).";
    if (request.references?.some((r) => !BLOB_REF.test(r))) return "references: uploads of the artifact (/_blob/<id>).";
    return null;
  }
  function clipProvenanceRequest(request) {
    const asked = { prompt: request.prompt };
    if (request.seconds !== void 0) asked.seconds = request.seconds;
    if (request.kind === "music" && request.instrumental !== void 0) asked.instrumental = request.instrumental;
    if (request.kind === "sfx" && request.loop !== void 0) asked.loop = request.loop;
    if (request.kind === "video") {
      for (const key of ["aspect", "size", "firstFrame", "references", "audio", "quality"]) if (request[key] !== void 0) asked[key] = request[key];
    }
    return asked;
  }

  // packages/protocol/src/media-tools.ts
  var MEDIA_TOOL_FETCH_MAX_BYTES = 64 << 20;
  var MEDIA_TOOL_ORIGINS = Object.freeze(["content", "dir", "url"]);
  var MEDIA_TOOL_SLOW_KINDS = Object.freeze(["music", "video"]);
  var MEDIA_TOOL_PRESETS = Object.freeze([
    {
      name: "elevenlabs-speech",
      label: "ElevenLabs (MCP)",
      tool: "text_to_speech",
      kinds: ["speech"],
      remote: true,
      checked: "github.com/elevenlabs/elevenlabs-mcp, elevenlabs_mcp/server.py (0.12.2)",
      map: {
        speech: {
          args: { text: "{text}", voice_id: "{voice}", model_id: "{model}", output_directory: "{outDir}" },
          result: { from: ["content", "dir"] },
          caps: { timestamps: false, formats: ["mp3"], instructions: false },
          voices: { tool: "search_voices", items: ["structuredContent.result[*]", "json[*]"], id: "id", name: "name" }
        }
      }
    },
    {
      name: "minimax-speech",
      label: "MiniMax (MCP)",
      tool: "text_to_audio",
      kinds: ["speech"],
      remote: true,
      checked: "github.com/MiniMax-AI/MiniMax-MCP, minimax_mcp/server.py",
      map: {
        speech: {
          args: { text: "{text}", voice_id: "{voice}", model: "{model}", output_directory: "{outDir}" },
          result: { from: ["content", "url", "dir"] },
          caps: {
            timestamps: false,
            formats: ["mp3"],
            instructions: false,
            defaultVoice: "female-shaonv",
            voices: [{ id: "female-shaonv" }, { id: "male-qn-qingse" }, { id: "audiobook_female_1" }, { id: "cute_boy" }, { id: "Charming_Lady" }]
          }
        }
      }
    },
    {
      name: "minimax-image",
      label: "MiniMax (MCP)",
      tool: "text_to_image",
      kinds: ["image"],
      remote: true,
      checked: "github.com/MiniMax-AI/MiniMax-MCP, minimax_mcp/server.py",
      map: {
        image: {
          args: {
            prompt: "{prompt}",
            aspect_ratio: "{aspect}",
            n: "{count}",
            model: "{model}",
            area: { $from: "quality", map: { draft: "1K", standard: "2K", high: "4K" }, default: "2K" },
            output_directory: "{outDir}"
          },
          result: { from: ["content", "url", "dir"] },
          caps: { references: false, transparent: false, maxCount: 4, aspects: ["1:1", "16:9", "4:3", "3:2", "2:3", "3:4", "9:16", "21:9"] }
        }
      }
    },
    {
      name: "elevenlabs-sfx",
      label: "ElevenLabs (MCP)",
      tool: "text_to_sound_effects",
      kinds: ["sfx"],
      remote: true,
      checked: "github.com/elevenlabs/elevenlabs-mcp, elevenlabs_mcp/server.py (0.12.2)",
      map: {
        sfx: {
          // One sound a call, 0.5 to 5 seconds (the tool refuses others).
          args: { text: "{prompt}", duration_seconds: "{seconds}", loop: "{loop}", output_directory: "{outDir}" },
          result: { from: ["content", "dir"] },
          caps: { loop: true, seconds: { min: 0.5, max: 5 } },
          perCall: 1
        }
      }
    },
    {
      name: "elevenlabs-music",
      label: "ElevenLabs (MCP)",
      tool: "compose_music",
      kinds: ["music"],
      remote: true,
      checked: "github.com/elevenlabs/elevenlabs-mcp, elevenlabs_mcp/server.py (0.12.2)",
      map: {
        music: {
          // One piece a call, 3 to 600 seconds, by `music_length_ms`.
          args: { prompt: "{prompt}", music_length_ms: "{ms}", force_instrumental: "{instrumental}", model_id: "{model}", output_directory: "{outDir}" },
          result: { from: ["content", "dir"] },
          caps: { instrumental: true, seconds: { min: 3, max: 600 } },
          perCall: 1
        }
      }
    },
    {
      name: "minimax-video",
      label: "MiniMax (MCP)",
      tool: "generate_video",
      kinds: ["video"],
      remote: true,
      checked: "github.com/MiniMax-AI/MiniMax-MCP, minimax_mcp/server.py (generate_video, query_video_generation)",
      map: {
        video: {
          // Its models take 6 or 10 seconds; the resolution is left to the model's default, which takes both.
          args: {
            prompt: "{prompt}",
            model: "{model}",
            first_frame_image: "{firstFrame}",
            duration: { $from: "seconds", nearest: [6, 10] },
            output_directory: "{outDir}",
            async_mode: true
          },
          result: { from: ["content", "url", "dir"] },
          caps: { seconds: { min: 6, max: 10 }, firstFrame: true },
          wait: {
            tool: "query_video_generation",
            args: { task_id: "{task}", output_directory: "{outDir}" },
            task: { after: "Task ID: " },
            pending: { text: ["still processing"] },
            every: 20
          }
        }
      }
    }
  ]);
  var SKIP = Symbol("skip");

  // packages/protocol/src/media.ts
  var MEDIA_KINDS = Object.freeze(["speech", "transcript", "image", "music", "sfx", "video"]);
  var isMediaKind = (value) => typeof value === "string" && MEDIA_KINDS.includes(value);
  var MEDIA_PREFERS = Object.freeze(["app", "source"]);
  var MEDIA_MAX_LINES = 100;
  var MEDIA_MAX_LINE_CHARS = 3e3;
  var MEDIA_MAX_SPEECH_CHARS = 12e3;
  var MEDIA_MAX_IMAGES = 4;
  var MEDIA_MAX_REFERENCES = 4;
  var MEDIA_MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
  var MEDIA_MAX_PROMPT_CHARS = 8e3;
  var MEDIA_MAX_TRANSCRIPT_BYTES = 25 * 1024 * 1024;
  var MEDIA_MAX_HINTS = 100;
  var MEDIA_ERROR_CODES = Object.freeze([...SAMPLE_ERROR_CODES, "no_source", "unsupported"]);
  var MEDIA_COMMAND = Object.freeze({ describe: "describe", run: "run", version: 1 });
  var MEDIA_REFUSAL_CODES = Object.freeze(["rate_limited", "unavailable", "not_granted", "session_expired", "unsupported", "invalid_request"]);
  var MEDIA_PUT_MAX_BYTES = 64 * 1024 * 1024;
  var KEY_LIKE = /\b(?:sk|pk|rk|ak)[-_][A-Za-z0-9_-]{12,}|\bAIza[A-Za-z0-9_-]{20,}|\b(?:xox[abpr]|gh[pousr])[-_][A-Za-z0-9_-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|\b(?=[A-Za-z0-9_-]{32,})(?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g;
  function provenanceText(text, max) {
    return text.replace(KEY_LIKE, "[removed]").slice(0, max);
  }
  function mediaProvenanceOf(value, by, at, made) {
    if (!isRecord2(value)) return { problem: "provenance: {kind, source, name?, model?, request?}, an object." };
    if (!isMediaKind(value.kind)) return { problem: `provenance.kind: one of ${MEDIA_KINDS.join(", ")}.` };
    const source = typeof value.source === "string" ? provenanceText(value.source.trim(), 200) : "";
    if (!source) return { problem: "provenance.source: what made the file (the service or tool, as the person would name it)." };
    const name = typeof value.name === "string" && value.name.trim() ? provenanceText(value.name.trim(), 200) : source;
    const id = typeof value.model === "string" ? value.model.trim() : "";
    const model = value.kind === "image" && /^doubao-seedream-5-0-flash-\d{6}$/.test(id) ? id : provenanceText(id, 200);
    const raw = isRecord2(value.request) ? value.request : {};
    const request = {};
    const text = (key, max) => {
      const v = raw[key];
      if (typeof v === "string" && v.trim()) request[key] = provenanceText(v, max);
    };
    text("prompt", MEDIA_MAX_PROMPT_CHARS);
    text("text", MEDIA_MAX_LINE_CHARS);
    text("say", MEDIA_MAX_LINE_CHARS);
    text("voice", 200);
    text("instructions", 2e3);
    text("language", 35);
    if (typeof raw.aspect === "string" && /^\d{1,2}:\d{1,2}$/.test(raw.aspect)) request.aspect = raw.aspect;
    const side = (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 1e5;
    if (isRecord2(raw.size) && side(raw.size.w) && side(raw.size.h)) request.size = { w: raw.size.w, h: raw.size.h };
    if (raw.background === "opaque" || raw.background === "transparent") request.background = raw.background;
    if (raw.quality === "draft" || raw.quality === "standard" || raw.quality === "high") request.quality = raw.quality;
    if (Array.isArray(raw.references)) {
      const refs = raw.references.filter((r) => typeof r === "string" && !!r).slice(0, MEDIA_MAX_REFERENCES).map(fileRefText);
      if (refs.length) request.references = refs;
    }
    if (typeof raw.seconds === "number" && Number.isFinite(raw.seconds) && raw.seconds > 0 && raw.seconds <= 3600) request.seconds = raw.seconds;
    for (const flag of ["instrumental", "loop", "audio"]) if (typeof raw[flag] === "boolean") request[flag] = raw[flag];
    if (typeof raw.firstFrame === "string" && raw.firstFrame) request.firstFrame = fileRefText(raw.firstFrame);
    const who = made ?? keptMaker(value, by);
    const app = who.maker === "app" && typeof who.app === "string" && who.app.trim() ? provenanceText(who.app.trim(), 100) : void 0;
    return { kind: value.kind, source, name, ...model ? { model } : {}, request, by, maker: who.maker, ...app ? { app } : {}, at };
  }
  var fileRefText = (ref) => MEDIA_BLOB_REF.test(ref) ? ref : provenanceText(ref, 300);
  function keptMaker(value, by) {
    if (value.maker === "source") return { maker: "source" };
    if (value.maker === "app") return typeof value.app === "string" ? { maker: "app", app: value.app } : { maker: "app" };
    return { maker: by === "agent" ? "app" : "source" };
  }
  function mediaProvenanceFor(request, made, by, at) {
    const asked = {};
    if (request.kind === "speech") {
      const line = request.lines[(made.line ?? 1) - 1];
      if (line) {
        asked.text = line.text;
        if (line.say !== void 0) asked.say = line.say;
      }
      const voice = made.voice || request.voice;
      if (voice) asked.voice = voice;
      if (request.instructions) asked.instructions = request.instructions;
      if (request.language) asked.language = request.language;
    } else if (request.kind === "image") {
      asked.prompt = request.prompt;
      for (const key of ["aspect", "size", "background", "quality", "references", "language"]) if (request[key] !== void 0) asked[key] = request[key];
    } else Object.assign(asked, clipProvenanceRequest(request));
    const out = mediaProvenanceOf({ kind: request.kind, source: made.source, name: made.name, ...made.model ? { model: made.model } : {}, request: asked }, by, at, { maker: "source" });
    return "problem" in out ? { kind: request.kind, source: made.source, name: made.name, request: {}, by, maker: "source", at } : out;
  }
  var FRAME_MEDIA_ROUTES = Object.freeze({
    /** `POST` {@link FrameMediaRequest} → NDJSON of {@link MediaStreamEvent}s, ended by `done` or `error`. */
    call: "/api/frame/media",
    /** `GET` → {@link MediaOffers}, or `{error}`. */
    limits: "/api/frame/media/limits",
    /** `GET ?ref=` → {@link MediaProvenanceResponse}, or `{error}`. */
    provenance: "/api/frame/media/provenance"
  });
  function pageMediaRequestProblem(value) {
    const problem = mediaRequestProblem(value);
    if (problem) return problem;
    const request = value;
    if (request.kind === "transcript" && !MEDIA_BLOB_REF.test(request.audio)) return "audio: an upload of the artifact (/_blob/<id>).";
    if (request.kind === "image" && request.references?.some((r) => !MEDIA_BLOB_REF.test(r))) return "references: uploads of the artifact (/_blob/<id>).";
    if (request.kind === "music" || request.kind === "sfx" || request.kind === "video") return pageClipRequestProblem(request);
    return null;
  }
  var MEDIA_LIBRARY_ROUTES = Object.freeze({
    /** `GET` → {@link MediaListResponse}. */
    mediaList: "media.list",
    /** `POST` {@link MediaSetRequest} → {@link MediaListResponse}. */
    mediaSet: "media.set",
    /** `POST` {@link MediaRemoveRequest} → {@link MediaListResponse}. */
    mediaRemove: "media.remove",
    /** `POST` {@link MediaTestRequest} → {@link MediaTestResult}. */
    mediaTest: "media.test",
    /** `POST` {@link MediaDescribeRequest} → {@link MediaDescribeResult}. */
    mediaDescribe: "media.describe",
    /** `POST` → {@link MediaInstallResult}. */
    mediaInstall: "media.install",
    /** `POST` {@link MediaArtifactRequest} → `{ok, media}`: one artifact's media source or permission (the AI models panel). */
    mediaArtifact: "media.artifact",
    /** `POST` `MediaToolsRequest` → `MediaToolsResponse`: the connectors and their tools a source can bind (media-tools.ts). */
    mediaTools: "media.tools"
  });
  var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  var isText2 = (value, max) => typeof value === "string" && value.trim() !== "" && value.length <= max;
  function optionsProblem(value) {
    if (value === void 0) return null;
    if (!isRecord2(value) || Object.values(value).some((group) => !isRecord2(group))) return 'options: {"<source name>": {...}}, an object of objects.';
    if (JSON.stringify(value).length > 16384) return "options: at most 16 KB.";
    return null;
  }
  var MEDIA_BLOB_REF = /^\/_blob\/([0-9a-f]{32})$/;
  var isFileRef2 = (value) => typeof value === "string" && (MEDIA_BLOB_REF.test(value) || value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\"));
  function mediaRequestProblem(value) {
    if (!isRecord2(value)) return "args: {kind, …}, an object.";
    const kind = value.kind;
    if (!isMediaKind(kind)) return `kind: one of ${MEDIA_KINDS.join(", ")}.`;
    const options = optionsProblem(value.options);
    if (options) return options;
    if (value.language !== void 0 && !isText2(value.language, 35)) return "language: a language tag such as en or zh-CN.";
    if (kind === "speech") {
      const lines = value.lines;
      if (!Array.isArray(lines) || !lines.length) return "lines: [{text, say?}, …], at least one.";
      if (lines.length > MEDIA_MAX_LINES) return `lines: at most ${MEDIA_MAX_LINES} in one call.`;
      let total = 0;
      for (const [i, line] of lines.entries()) {
        if (!isRecord2(line) || !isText2(line.text, MEDIA_MAX_LINE_CHARS)) return `lines[${i}].text: the words, at most ${MEDIA_MAX_LINE_CHARS} characters.`;
        if (line.say !== void 0 && !isText2(line.say, MEDIA_MAX_LINE_CHARS)) return `lines[${i}].say: what the voice is sent, at most ${MEDIA_MAX_LINE_CHARS} characters.`;
        total += (typeof line.say === "string" ? line.say : line.text).length;
      }
      if (total > MEDIA_MAX_SPEECH_CHARS) return `lines: at most ${MEDIA_MAX_SPEECH_CHARS} characters in one call (split them across calls).`;
      if (value.voice !== void 0 && !isText2(value.voice, 200)) return "voice: the source's voice id.";
      if (value.instructions !== void 0 && !isText2(value.instructions, 2e3)) return "instructions: the manner, at most 2000 characters.";
      if (value.format !== void 0 && value.format !== "wav" && value.format !== "mp3") return "format: wav or mp3.";
      if (value.timestamps !== void 0 && !["require", "prefer", "none"].includes(value.timestamps)) return "timestamps: require, prefer or none.";
      return null;
    }
    if (kind === "transcript") {
      if (!isFileRef2(value.audio)) return "audio: the recording, an upload of the artifact (/_blob/<id>) or an absolute path.";
      if (value.granularity !== void 0 && value.granularity !== "segment" && value.granularity !== "word") return "granularity: segment or word.";
      if (value.hints !== void 0) {
        if (!Array.isArray(value.hints) || value.hints.length > MEDIA_MAX_HINTS || value.hints.some((h) => !isText2(h, 200))) return `hints: at most ${MEDIA_MAX_HINTS} names or terms.`;
      }
      return null;
    }
    if (kind === "music" || kind === "sfx" || kind === "video") return mediaClipRequestProblem(value);
    if (!isText2(value.prompt, MEDIA_MAX_PROMPT_CHARS)) return `prompt: what to draw, at most ${MEDIA_MAX_PROMPT_CHARS} characters.`;
    if (value.aspect !== void 0 && !(typeof value.aspect === "string" && /^\d{1,2}:\d{1,2}$/.test(value.aspect))) return "aspect: width:height, such as 16:9.";
    if (value.size !== void 0) {
      const size = value.size;
      const side = (n) => typeof n === "number" && Number.isInteger(n) && n >= 16 && n <= 8192;
      if (!isRecord2(size) || !side(size.w) || !side(size.h)) return "size: {w, h}, whole pixels from 16 to 8192.";
    }
    if (value.count !== void 0 && !(typeof value.count === "number" && Number.isInteger(value.count) && value.count >= 1 && value.count <= MEDIA_MAX_IMAGES)) {
      return `count: 1 to ${MEDIA_MAX_IMAGES}.`;
    }
    if (value.references !== void 0) {
      if (!Array.isArray(value.references) || value.references.length > MEDIA_MAX_REFERENCES || value.references.some((r) => !isFileRef2(r))) {
        return `references: at most ${MEDIA_MAX_REFERENCES} pictures, each an upload of the artifact (/_blob/<id>) or an absolute path.`;
      }
    }
    if (value.background !== void 0 && value.background !== "opaque" && value.background !== "transparent") return "background: opaque or transparent.";
    if (value.quality !== void 0 && !["draft", "standard", "high"].includes(value.quality)) return "quality: draft, standard or high.";
    return null;
  }

  // packages/protocol/src/media-measure.ts
  var hundredths = (seconds2) => Math.ceil(seconds2 * 100 - 1e-9) / 100;
  var view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  var ascii = (bytes, at, length) => {
    let out = "";
    for (let i = at; i < at + length && i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  };
  var MEDIA_EXTENSIONS = {
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
    "audio/x-flac": "flac",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif"
  };
  function mediaExtension(mime, fallback = "bin") {
    const type = mime.split(";")[0].trim().toLowerCase();
    return Object.hasOwn(MEDIA_EXTENSIONS, type) ? MEDIA_EXTENSIONS[type] : fallback;
  }
  function sniffImage(bytes) {
    if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
    if (bytes.length >= 6 && ascii(bytes, 0, 3) === "GIF") return "image/gif";
    return null;
  }
  function sniffAudio(bytes) {
    if (bytes.length >= 3 && ascii(bytes, 0, 3) === "ID3") return "audio/mpeg";
    if (bytes.length >= 2 && bytes[0] === 255 && (bytes[1] & 224) === 224 && (bytes[1] & 6) !== 0) return "audio/mpeg";
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "audio/wav";
    return null;
  }
  function sniffVideo(bytes) {
    if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") return ascii(bytes, 8, 4) === "qt  " ? "video/quicktime" : "video/mp4";
    if (bytes.length >= 4 && bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163) return "video/webm";
    return null;
  }
  function mediaContentType(bytes, fallback) {
    const type = fallback.split(";")[0].trim().toLowerCase();
    return sniffImage(bytes) ?? sniffAudio(bytes) ?? (type.startsWith("video/") ? sniffVideo(bytes) : null) ?? type;
  }
  function wavSeconds(bytes) {
    if (bytes.length < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") return null;
    const data = view(bytes);
    let byteRate = 0;
    let at = 12;
    while (at + 8 <= bytes.length) {
      const id = ascii(bytes, at, 4);
      const size = data.getUint32(at + 4, true);
      if (id === "fmt " && at + 20 <= bytes.length) byteRate = data.getUint32(at + 16, true);
      if (id === "data") {
        if (!byteRate) return null;
        const held = Math.min(size === 0 || size === 4294967295 ? Number.POSITIVE_INFINITY : size, bytes.length - at - 8);
        return hundredths(held / byteRate);
      }
      at += 8 + size + size % 2;
    }
    return null;
  }
  var MP3_BITRATES = {
    // [version][layer]: kbit/s by index 1..14 (MPEG-1, MPEG-2/2.5)
    "1-1": [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    "1-2": [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    "1-3": [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    "2-1": [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    "2-2": [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    "2-3": [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
  };
  var MP3_RATES = { 3: [44100, 48e3, 32e3], 2: [22050, 24e3, 16e3], 0: [11025, 12e3, 8e3] };
  function mp3Frame(bytes, at) {
    if (at + 4 > bytes.length || bytes[at] !== 255 || (bytes[at + 1] & 224) !== 224) return null;
    const versionBits = bytes[at + 1] >> 3 & 3;
    const layerBits = bytes[at + 1] >> 1 & 3;
    if (versionBits === 1 || layerBits === 0) return null;
    const bitrateIndex = bytes[at + 2] >> 4;
    const rateIndex = bytes[at + 2] >> 2 & 3;
    if (bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
    const padding = bytes[at + 2] >> 1 & 1;
    const v1 = versionBits === 3;
    const layer = 4 - layerBits;
    const kbps = MP3_BITRATES[`${v1 ? 1 : 2}-${layer}`][bitrateIndex - 1];
    const rate = MP3_RATES[versionBits][rateIndex];
    const samples = layer === 1 ? 384 : layer === 2 ? 1152 : v1 ? 1152 : 576;
    const length = layer === 1 ? (Math.floor(12 * kbps * 1e3 / rate) + padding) * 4 : Math.floor(samples / 8 * kbps * 1e3 / rate) + padding;
    if (length < 4) return null;
    return { length, samples, rate, v1, mono: bytes[at + 3] >> 6 === 3 };
  }
  function id3End(bytes) {
    if (bytes.length < 10 || ascii(bytes, 0, 3) !== "ID3") return 0;
    const size = (bytes[6] & 127) << 21 | (bytes[7] & 127) << 14 | (bytes[8] & 127) << 7 | bytes[9] & 127;
    return 10 + size + (bytes[5] & 16 ? 10 : 0);
  }
  function mp3Seconds(bytes) {
    let at = id3End(bytes);
    let first = null;
    for (let scan = 0; at + 4 <= bytes.length && scan < 64 * 1024; at++, scan++) {
      const frame = mp3Frame(bytes, at);
      if (frame && (at + frame.length + 4 > bytes.length || mp3Frame(bytes, at + frame.length))) {
        first = frame;
        break;
      }
    }
    if (!first) return null;
    const data = view(bytes);
    const side = first.v1 ? first.mono ? 17 : 32 : first.mono ? 9 : 17;
    const xing = at + 4 + side;
    const tag = ascii(bytes, xing, 4);
    const end = Math.min(at + first.length, bytes.length);
    if ((tag === "Xing" || tag === "Info") && xing + 12 <= end) {
      const flags = data.getUint32(xing + 4);
      const frames = flags & 1 ? data.getUint32(xing + 8) : 0;
      if (frames > 0) {
        const samples = frames * first.samples;
        const encoder = xing + 12 + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
        if (encoder + 24 <= end && ["LAME", "Lavf", "Lavc"].includes(ascii(bytes, encoder, 4))) {
          const packed = data.getUint16(encoder + 21) << 8 | bytes[encoder + 23];
          const skip = (packed >> 12) + (packed & 4095);
          if (skip < samples) return hundredths((samples - skip) / first.rate);
        }
        return hundredths(samples / first.rate);
      }
    }
    if (ascii(bytes, at + 36, 4) === "VBRI" && at + 36 + 18 <= bytes.length) {
      const frames = data.getUint32(at + 36 + 14);
      if (frames > 0) return hundredths(frames * first.samples / first.rate);
    }
    let seconds2 = 0;
    let count = 0;
    while (at + 4 <= bytes.length) {
      const frame = mp3Frame(bytes, at);
      if (!frame) break;
      seconds2 += frame.samples / frame.rate;
      count++;
      at += frame.length;
    }
    return count ? hundredths(seconds2) : null;
  }
  function audioSeconds(bytes, mime) {
    const type = (mime ?? "").split(";")[0].trim().toLowerCase();
    if (type === "audio/mpeg" || type === "audio/mp3") return mp3Seconds(bytes) ?? wavSeconds(bytes);
    return wavSeconds(bytes) ?? mp3Seconds(bytes);
  }
  function imageSize(bytes) {
    if (bytes.length < 12) return null;
    const data = view(bytes);
    if (bytes[0] === 137 && ascii(bytes, 1, 3) === "PNG" && bytes.length >= 24 && ascii(bytes, 12, 4) === "IHDR") {
      return { w: data.getUint32(16), h: data.getUint32(20), mime: "image/png" };
    }
    if (ascii(bytes, 0, 4) === "GIF8") return { w: data.getUint16(6, true), h: data.getUint16(8, true), mime: "image/gif" };
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP" && bytes.length >= 30) {
      const chunk = ascii(bytes, 12, 4);
      if (chunk === "VP8 ") return { w: data.getUint16(26, true) & 16383, h: data.getUint16(28, true) & 16383, mime: "image/webp" };
      if (chunk === "VP8L") {
        const b = (i) => bytes[21 + i];
        return { w: 1 + ((b(1) & 63) << 8 | b(0)), h: 1 + ((b(3) & 15) << 10 | b(2) << 2 | (b(1) & 192) >> 6), mime: "image/webp" };
      }
      if (chunk === "VP8X") {
        const u24 = (i) => bytes[i] | bytes[i + 1] << 8 | bytes[i + 2] << 16;
        return { w: 1 + u24(24), h: 1 + u24(27), mime: "image/webp" };
      }
      return null;
    }
    if (bytes[0] === 255 && bytes[1] === 216) {
      let at = 2;
      while (at + 4 <= bytes.length) {
        if (bytes[at] !== 255) return null;
        const marker = bytes[at + 1];
        if (marker === 255) {
          at++;
          continue;
        }
        if (marker === 216 || marker === 1 || marker >= 208 && marker <= 215) {
          at += 2;
          continue;
        }
        const length = data.getUint16(at + 2);
        const sof = marker >= 192 && marker <= 207 && marker !== 196 && marker !== 200 && marker !== 204;
        if (sof && at + 9 <= bytes.length) return { w: data.getUint16(at + 7), h: data.getUint16(at + 5), mime: "image/jpeg" };
        if (length < 2) return null;
        at += 2 + length;
      }
    }
    return null;
  }
  function* boxes(bytes, data, from, to) {
    let at = from;
    while (at + 8 <= to) {
      let size = data.getUint32(at);
      const type = ascii(bytes, at + 4, 4);
      let body = at + 8;
      if (size === 1) {
        if (at + 16 > to) return;
        const large = data.getUint32(at + 8) * 2 ** 32 + data.getUint32(at + 12);
        size = large;
        body = at + 16;
      } else if (size === 0) size = to - at;
      if (size < body - at || at + size > to) return;
      yield { type, body, end: at + size };
      at += size;
    }
  }
  function boxIn(bytes, data, from, to, type) {
    for (const box of boxes(bytes, data, from, to)) if (box.type === type) return box;
    return null;
  }
  function videoInfo(bytes) {
    if (bytes.length < 16) return null;
    const data = view(bytes);
    const moov = boxIn(bytes, data, 0, bytes.length, "moov");
    if (!moov) return null;
    const mvhd = boxIn(bytes, data, moov.body, moov.end, "mvhd");
    if (!mvhd) return null;
    const v1 = bytes[mvhd.body] === 1;
    const timescale = data.getUint32(mvhd.body + (v1 ? 20 : 12));
    const duration = v1 ? data.getUint32(mvhd.body + 24) * 2 ** 32 + data.getUint32(mvhd.body + 28) : data.getUint32(mvhd.body + 16);
    if (!timescale) return null;
    let w = 0;
    let h = 0;
    let audio = false;
    for (const trak of boxes(bytes, data, moov.body, moov.end)) {
      if (trak.type !== "trak") continue;
      const mdia = boxIn(bytes, data, trak.body, trak.end, "mdia");
      const hdlr = mdia ? boxIn(bytes, data, mdia.body, mdia.end, "hdlr") : null;
      const handler = hdlr && hdlr.body + 12 <= hdlr.end ? ascii(bytes, hdlr.body + 8, 4) : "";
      if (handler === "soun") audio = true;
      if (handler !== "vide" || w) continue;
      const tkhd = boxIn(bytes, data, trak.body, trak.end, "tkhd");
      if (!tkhd) continue;
      const matrix = tkhd.body + (bytes[tkhd.body] === 1 ? 52 : 40);
      if (matrix + 44 > tkhd.end) continue;
      const width = data.getUint32(matrix + 36) / 65536;
      const height = data.getUint32(matrix + 40) / 65536;
      const turned = data.getInt32(matrix) === 0 && data.getInt32(matrix + 4) !== 0;
      w = Math.round(turned ? height : width);
      h = Math.round(turned ? width : height);
    }
    if (!w || !h) return null;
    return { w, h, dur: hundredths(duration / timescale), audio };
  }
  function mediaMetadata(bytes, mime) {
    const type = mime.split(";")[0].trim().toLowerCase();
    if (type.startsWith("video/")) {
      const info = videoInfo(bytes);
      return info ? { dur: info.dur, w: info.w, h: info.h } : {};
    }
    if (type.startsWith("audio/")) {
      const dur = audioSeconds(bytes, type);
      return dur === null ? {} : { dur };
    }
    if (type.startsWith("image/")) {
      const size = imageSize(bytes);
      return size ? { w: size.w, h: size.h } : {};
    }
    return {};
  }

  // packages/protocol/src/media-site.ts
  var SITE_MEDIA_EDITORS_ONLY = "Only people who can edit this artifact can make media for it here.";
  var SITE_MEDIA_VIDEO_REASON = "Video is not made on a site: a clip takes minutes, a browser tab closed meanwhile would lose a clip already paid for, and the site keeps no task running that long.";
  function mediaInputRefs(request) {
    const fields = request;
    const out = [];
    if (typeof fields.audio === "string") out.push({ name: "audio", ref: fields.audio });
    if (Array.isArray(fields.references)) fields.references.forEach((ref, i) => typeof ref === "string" && out.push({ name: `reference-${i + 1}`, ref }));
    return out;
  }
  var SiteMediaFailure = class extends Error {
    code;
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  };
  var isRecord3 = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  function measured(file, want, label) {
    if (!isRecord3(file) || !(file.bytes instanceof Uint8Array) || !file.bytes.length) throw new SiteMediaFailure("upstream_error", `${label} answered an empty file.`);
    const mime = mediaContentType(file.bytes, typeof file.mime === "string" ? file.mime : "");
    if (!mime.startsWith(`${want}/`)) throw new SiteMediaFailure("upstream_error", `${label} made ${mime || "a file of no type"} where ${want === "audio" ? "audio" : "a picture"} was asked for.`);
    const size = mediaMetadata(file.bytes, mime);
    return {
      mime,
      bytes: file.bytes,
      ...size.dur !== void 0 ? { dur: size.dur } : typeof file.dur === "number" && file.dur >= 0 ? { dur: file.dur } : {},
      ...size.w !== void 0 ? { w: size.w } : typeof file.w === "number" ? { w: file.w } : {},
      ...size.h !== void 0 ? { h: size.h } : typeof file.h === "number" ? { h: file.h } : {}
    };
  }
  async function speech({ request, made, by, store }, model, keep) {
    const asked = request;
    const clips2 = [];
    for (const file of made.files) {
      const out2 = measured(file, "audio", by.label);
      const n = typeof file.n === "number" && Number.isInteger(file.n) && file.n >= 1 && file.n <= asked.lines.length ? file.n : clips2.length + 1;
      const ref = await store({ bytes: out2.bytes, mime: out2.mime, name: `line-${String(n).padStart(3, "0")}.${mediaExtension(out2.mime)}` });
      const words = Array.isArray(file.words) && asked.timestamps !== "none" ? file.words.filter((w) => isRecord3(w) && typeof w.text === "string" && typeof w.start === "number" && typeof w.end === "number") : void 0;
      clips2.push({ n, ref, mime: out2.mime, dur: out2.dur ?? 0, bytes: out2.bytes.length, ...words?.length ? { words } : {} });
      keep(ref, { line: n, ...typeof made.voice === "string" && made.voice ? { voice: made.voice } : {} });
    }
    clips2.sort((a, b) => a.n - b.n);
    const failed = Array.isArray(made.failed) ? made.failed.filter((f) => isRecord3(f) && typeof f.n === "number").map((f) => ({ n: f.n, code: String(f.code ?? "upstream_error").slice(0, 40), message: String(f.message ?? "").slice(0, 500) })) : [];
    if (!clips2.length) throw new SiteMediaFailure("upstream_error", failed[0]?.message ? `${by.label}: ${failed[0].message}` : `${by.label} made no audio.`);
    const out = { clips: clips2, model, voice: typeof made.voice === "string" ? made.voice : asked.voice ?? "" };
    if (failed.length) out.failed = failed;
    return out;
  }
  async function transcript({ request, made, audio }, model) {
    const asked = request;
    const text = typeof made.text === "string" ? made.text : "";
    const dur = audio ? audioSeconds(audio.bytes, audio.mime) ?? void 0 : void 0;
    let segments = Array.isArray(made.segments) ? made.segments.filter((s) => isRecord3(s) && typeof s.text === "string" && typeof s.start === "number" && typeof s.end === "number") : [];
    if (!segments.length && text.trim()) segments = [{ start: 0, end: dur ?? 0, text: text.trim() }];
    if (asked.granularity !== "word") segments = segments.map(({ words: _words, ...rest }) => rest);
    return { text, segments, model, ...typeof made.language === "string" ? { language: made.language } : {}, ...dur !== void 0 ? { dur } : {} };
  }
  async function image({ made, by, store }, model, keep) {
    const images = [];
    for (const [i, file] of made.files.entries()) {
      const out = measured(file, "image", by.label);
      const ref = await store({ bytes: out.bytes, mime: out.mime, name: `image-${i + 1}.${mediaExtension(out.mime)}` });
      images.push({ ref, mime: out.mime, w: out.w ?? 0, h: out.h ?? 0, bytes: out.bytes.length });
      keep(ref, {});
    }
    if (!images.length) throw new SiteMediaFailure("upstream_error", `${by.label} made no picture.`);
    return { images, model, ...typeof made.revisedPrompt === "string" && made.revisedPrompt ? { revisedPrompt: made.revisedPrompt.slice(0, 4e3) } : {} };
  }
  async function clips({ request, made, by, store }, model, keep) {
    const asked = request;
    const count = asked.count ?? 1;
    const stem = asked.kind === "music" ? "music" : "sound";
    const out = [];
    const taken = (n) => out.some((c) => c.n === n);
    const free = () => {
      let n = 1;
      while (taken(n)) n++;
      return n;
    };
    for (const file of made.files) {
      const measuredFile = measured(file, "audio", by.label);
      const n = typeof file.n === "number" && Number.isInteger(file.n) && file.n >= 1 && file.n <= count && !taken(file.n) ? file.n : free();
      const ref = await store({ bytes: measuredFile.bytes, mime: measuredFile.mime, name: `${stem}-${n}.${mediaExtension(measuredFile.mime)}` });
      out.push({ n, ref, mime: measuredFile.mime, dur: measuredFile.dur ?? 0, bytes: measuredFile.bytes.length });
      keep(ref, {});
    }
    out.sort((a, b) => a.n - b.n);
    const failed = Array.isArray(made.failed) ? made.failed.filter((f) => isRecord3(f) && typeof f.n === "number").map((f) => ({ n: f.n, code: String(f.code ?? "upstream_error").slice(0, 40), message: String(f.message ?? "").slice(0, 500) })) : [];
    if (!out.length) throw new SiteMediaFailure("upstream_error", failed[0]?.message ? `${by.label}: ${failed[0].message}` : `${by.label} made no ${stem}.`);
    return { clips: out, model, ...failed.length ? { failed } : {} };
  }
  var SHAPES = { speech, transcript, image, music: clips, sfx: clips };
  var SITE_MEDIA_KINDS = Object.freeze(MEDIA_KINDS.filter((kind) => !!SHAPES[kind]));
  function siteMediaKindProblem(kind) {
    if (SHAPES[kind]) return null;
    if (kind === "video") return SITE_MEDIA_VIDEO_REASON;
    return `${kind} is not made on a site yet: make it on a computer, where the artifact's agent or your own sources can.`;
  }
  async function siteMediaResult(input) {
    const shape = SHAPES[input.request.kind];
    if (!shape) throw new SiteMediaFailure("unsupported", siteMediaKindProblem(input.request.kind));
    if (!isRecord3(input.made) || !Array.isArray(input.made.files)) throw new SiteMediaFailure("upstream_error", `${input.by.label} answered something that is not a result.`);
    const model = typeof input.made.model === "string" && input.made.model ? input.made.model.slice(0, 120) : input.by.label;
    const provenance = [];
    const keep = (ref, made) => {
      if (input.request.kind === "transcript") return;
      provenance.push({ ref, record: mediaProvenanceFor(input.request, { source: input.by.label, name: input.by.name, model, ...made }, input.caller, input.at) });
    };
    const result = await shape(input, model, keep);
    return { result, provenance };
  }
  var FRAME_SITE_MEDIA_ROUTES = Object.freeze({
    store: "/api/frame/media/store",
    keep: "/api/frame/media/keep"
  });

  // packages/server-sdk/src/frame/client/media-shell.ts
  var NO_SHELL = { code: "capability_disabled", message: "media is made by Open Artifacts around this page; this page was opened on its own." };
  var READ_TIMEOUT_MS = 6e4;
  function create(host) {
    const answers = /* @__PURE__ */ new Map();
    const calls = /* @__PURE__ */ new Map();
    const docs = /* @__PURE__ */ new Map();
    const timers = /* @__PURE__ */ new Map();
    let seq = 0;
    const docNow = () => host.doc?.() ?? 0;
    const clearTimer = (key) => {
      const timer = timers.get(key);
      if (timer) {
        clearTimeout(timer);
        timers.delete(key);
      }
    };
    const send = (method, args, onEvent) => {
      const key = `m${++seq}`;
      if (onEvent) {
        docs.set(key, docNow());
        answers.set(key, (ev) => {
          if (onEvent(ev)) {
            answers.delete(key);
            docs.delete(key);
          }
        });
      }
      if (!host.toOuter({ openArtifacts: "media_call", id: key, method, args })) {
        answers.delete(key);
        docs.delete(key);
        return null;
      }
      return key;
    };
    const errorOf = (ev) => ({
      code: typeof ev?.code === "string" ? ev.code : "upstream_error",
      message: typeof ev?.message === "string" ? ev.message : "The media call failed.",
      ...typeof ev?.fix === "string" ? { fix: ev.fix } : {}
    });
    async function readJson(url, init) {
      const r = await fetch(url, { credentials: "same-origin", ...init });
      const out = await r.json().catch(() => null);
      if (out?.error) throw Object.assign(new Error(String(out.error.message ?? "refused")), { code: out.error.code });
      if (!r.ok || !out) throw Object.assign(new Error(`HTTP ${r.status}`), { code: "upstream_error" });
      return out;
    }
    async function inputsOf(request) {
      const out = [];
      for (const { name, ref } of mediaInputRefs(request)) {
        const id = MEDIA_BLOB_REF.exec(ref)?.[1];
        const r = id ? await fetch(new URL(`/_blob/${id}`, location.href).href, { credentials: "same-origin" }) : null;
        if (!r?.ok) throw Object.assign(new Error(`${name === "audio" ? "audio" : "references"}: ${ref} is not an upload of this artifact.`), { code: "invalid_request" });
        out.push({ name, mime: (r.headers.get("content-type") ?? "").split(";")[0].trim(), bytes: new Uint8Array(await r.arrayBuffer()) });
      }
      return out;
    }
    async function finish(request, made, by, inputs) {
      const answer = await siteMediaResult({
        request,
        made,
        by,
        caller: "page",
        at: (/* @__PURE__ */ new Date()).toISOString(),
        ...inputs.find((i) => i.name === "audio") ? { audio: inputs.find((i) => i.name === "audio") } : {},
        store: async (file) => {
          const url = new URL(host.api(FRAME_SITE_MEDIA_ROUTES.store.slice("/api/frame/".length)));
          url.searchParams.set("type", file.mime);
          url.searchParams.set("name", file.name);
          const out = await readJson(url.href, { method: "POST", headers: { "Content-Type": file.mime }, body: file.bytes });
          return String(out.result?.url ?? "");
        }
      });
      if (answer.provenance.length) {
        await readJson(host.api(FRAME_SITE_MEDIA_ROUTES.keep.slice("/api/frame/".length)), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ records: answer.provenance })
        });
      }
      return answer.result;
    }
    async function run(id, request, reply) {
      if (calls.has(id)) return;
      host.toPage({ __frame_cap_ack: true, id });
      if (!host.edits) return reply({ error: { code: "not_granted", message: SITE_MEDIA_EDITORS_ONLY } });
      const problem = pageMediaRequestProblem(request);
      if (problem) return reply({ error: { code: "invalid_request", message: problem } });
      let inputs;
      try {
        inputs = await inputsOf(request);
      } catch (error) {
        return reply({ error: errorOf(error) });
      }
      let over = false;
      let key = "";
      const call = {
        key,
        doc: docNow(),
        end: (body) => {
          if (over) return;
          over = true;
          calls.delete(id);
          answers.delete(call.key);
          docs.delete(call.key);
          if (body) reply(body);
        }
      };
      calls.set(id, call);
      const sent = send("call", [request, inputs], (ev) => {
        if (over) return true;
        if (ev?.t === "progress" && typeof ev.done === "number") {
          host.toPage({ __frame_cap_p: true, id, p: { done: ev.done, ...typeof ev.total === "number" ? { total: ev.total } : {}, ...typeof ev.note === "string" ? { note: ev.note } : {} } });
          return false;
        }
        if (ev?.t === "error") {
          call.end({ error: errorOf(ev) });
          return true;
        }
        if (ev?.t === "made") {
          const made = ev.made;
          const by = ev.by;
          void finish(request, made, by, inputs).then(
            (result) => {
              send("stored", [{ result }]);
              call.end({ result });
            },
            (error) => {
              const failure = errorOf(error);
              send("stored", [{ error: failure }]);
              call.end({ error: failure });
            }
          );
          return true;
        }
        return false;
      });
      if (!sent) return call.end({ error: NO_SHELL });
      key = sent;
      call.key = sent;
    }
    function ask(method, reply) {
      const key = send(method, [], (ev) => {
        clearTimer(key);
        reply(ev?.t === "error" ? { error: errorOf(ev) } : { result: ev?.value ?? null });
        return true;
      });
      if (!key) return reply({ error: NO_SHELL });
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          answers.delete(key);
          docs.delete(key);
          reply({ error: { code: "upstream_error", message: "Open Artifacts did not answer." } });
        }, READ_TIMEOUT_MS)
      );
    }
    return {
      answer(m, a, reply) {
        const id = String(m.id ?? "");
        switch (m.method) {
          case "limits":
            return ask("limits", reply);
          case "provenance":
            void readJson(host.api(`media/provenance?ref=${encodeURIComponent(String(a?.ref ?? "").slice(0, 300))}`)).then(
              (out) => reply({ result: out }),
              (error) => reply({ error: errorOf(error) })
            );
            return;
          case "cancel": {
            const call = calls.get(String(a?.call ?? ""));
            if (call) {
              if (call.key) send("cancel", [call.key]);
              call.end({ error: { code: "cancelled", message: "The call was cancelled." } });
            }
            return reply({ result: null });
          }
          case "call":
            void run(id, a?.request, reply);
            return;
          default:
            return reply({ error: { code: "capability_removed", message: `media.${String(m.method)} is not served here.` } });
        }
      },
      event(id, ev) {
        answers.get(id)?.(ev);
      },
      drop() {
        for (const call of [...calls.values()]) {
          if (call.key) send("cancel", [call.key]);
          call.end(null);
        }
        for (const key of [...timers.keys()]) clearTimer(key);
        answers.clear();
        docs.clear();
      },
      dropBefore(doc) {
        for (const call of [...calls.values()]) {
          if (call.doc >= doc) continue;
          if (call.key) send("cancel", [call.key]);
          call.end(null);
        }
        for (const [key, asked] of [...docs]) {
          if (asked >= doc) continue;
          clearTimer(key);
          answers.delete(key);
          docs.delete(key);
        }
      }
    };
  }
  window.__openArtifactsMediaShell?.(create);
})();
