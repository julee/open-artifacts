"use strict";
(() => {
  // packages/protocol/src/sample.ts
  var SAMPLE_MAX_PROMPT_BYTES = 262144;
  var SAMPLE_MAX_TURNS = 1e3;
  var SAMPLE_MAX_IMAGES = 4;
  var SAMPLE_MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
  var SAMPLE_MAX_IMAGE_INPUT_SIDE = 1e4;
  var SAMPLE_MAX_IMAGE_INPUT_PIXELS = 64e6;
  var SAMPLE_IMAGE_TARGET_PIXELS = 12e5;
  var SAMPLE_IMAGE_MAX_SIDE = 1568;
  var SAMPLE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
  var SAMPLE_IMAGES_MAX_TOTAL_BYTES = 5 * 1024 * 1024;
  var SAMPLE_IMAGE_MEDIA_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  var SAMPLE_SEARCH_WITH_TOOLS = "a call can't have both tools and webSearch, so search in a separate call";
  var SAMPLE_MAX_TOOLS = 16;
  var SAMPLE_TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
  var SAMPLE_MAX_TOOL_DESCRIPTION_BYTES = 1024;
  var SAMPLE_MAX_TOOL_SCHEMA_BYTES = 4096;
  var SAMPLE_MAX_TOOL_SCHEMA_DEPTH = 8;
  var SAMPLE_MAX_TOOL_DEFINITIONS_BYTES = 32768;
  var SAMPLE_MAX_TOOL_RESULT_BYTES = 32768;
  var SAMPLE_TOOL_EXECUTE_MS = 15e4;
  var SAMPLE_ACKED_WAIT_MS = 9e5;
  var SAMPLE_MAX_RUNNING = 2;
  var SAMPLE_MAX_WAITING = 4;
  var SAMPLE_MAX_QUEUED_BEFORE_START = SAMPLE_MAX_RUNNING + SAMPLE_MAX_WAITING;
  var SAMPLE_CACHE_DEFAULT_MS = 3e5;
  var SAMPLE_CACHE_MAX_MS = 864e5;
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
  var isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  function sampleInputBytes(input) {
    if (typeof input === "string") return utf8.encode(input).length;
    if (!Array.isArray(input)) return 0;
    let n = 0;
    for (const turn of input) if (isRecord(turn) && typeof turn.content === "string") n += utf8.encode(turn.content).length;
    return n;
  }
  function sampleInputProblem(input) {
    if (typeof input === "string") return input.trim() ? null : "input is empty: pass the prompt as the first argument.";
    if (!Array.isArray(input)) {
      if (isRecord(input) && "prompt" in input) return "input: pass the prompt string itself as the first argument, not {prompt}.";
      return "input: a prompt string, or an array of {role, content} turns.";
    }
    if (!input.length) return "input: the turn list is empty.";
    if (input.length > SAMPLE_MAX_TURNS) return `input: at most ${SAMPLE_MAX_TURNS} turns.`;
    for (let i = 0; i < input.length; i++) {
      const turn = input[i];
      if (!isRecord(turn)) return `input[${i}]: a {role, content} object.`;
      if (turn.role !== "user" && turn.role !== "assistant") return `input[${i}].role: "user" or "assistant".`;
      if (typeof turn.content !== "string" || !turn.content.trim()) return `input[${i}].content: a non-empty string.`;
    }
    if (input[0].role !== "user") return "input: the first turn must be a user turn (standing instructions go in a leading user turn).";
    if (input[input.length - 1].role !== "user") return "input: the last turn must be a user turn.";
    return null;
  }
  function depthOf(value, depth = 0) {
    if (typeof value !== "object" || value === null) return depth;
    let max = depth + 1;
    for (const v of Object.values(value)) max = Math.max(max, depthOf(v, depth + 1));
    return max;
  }
  function sampleToolsProblem(tools) {
    if (!Array.isArray(tools)) return "tools: an array of {name, description, inputSchema?, execute} objects.";
    if (tools.length > SAMPLE_MAX_TOOLS) return `tools: at most ${SAMPLE_MAX_TOOLS}.`;
    const names = /* @__PURE__ */ new Set();
    let total = 0;
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i];
      if (!isRecord(tool)) return `tools[${i}]: a plain object.`;
      if (typeof tool.name !== "string" || !SAMPLE_TOOL_NAME_PATTERN.test(tool.name)) return `tools[${i}].name: 1-128 of A-Z a-z 0-9 _ -.`;
      if (names.has(tool.name)) return `tools[${i}].name: "${tool.name}" is already in the list.`;
      names.add(tool.name);
      if (typeof tool.description !== "string" || !tool.description.trim()) return `tools[${i}].description: required, what the tool does and returns.`;
      const descriptionBytes = utf8.encode(tool.description).length;
      if (descriptionBytes > SAMPLE_MAX_TOOL_DESCRIPTION_BYTES) return `tools[${i}].description: at most ${SAMPLE_MAX_TOOL_DESCRIPTION_BYTES} bytes.`;
      let schemaBytes = 0;
      if (tool.inputSchema !== void 0) {
        if (!isRecord(tool.inputSchema) || tool.inputSchema.type !== "object") return `tools[${i}].inputSchema: a JSON Schema {type: "object", ...}.`;
        let json;
        try {
          json = JSON.stringify(tool.inputSchema);
        } catch {
          return `tools[${i}].inputSchema: must be plain JSON.`;
        }
        schemaBytes = utf8.encode(json).length;
        if (schemaBytes > SAMPLE_MAX_TOOL_SCHEMA_BYTES) return `tools[${i}].inputSchema: at most ${SAMPLE_MAX_TOOL_SCHEMA_BYTES} bytes.`;
        if (depthOf(tool.inputSchema) > SAMPLE_MAX_TOOL_SCHEMA_DEPTH) return `tools[${i}].inputSchema: nested at most ${SAMPLE_MAX_TOOL_SCHEMA_DEPTH} deep.`;
      }
      total += utf8.encode(tool.name).length + descriptionBytes + schemaBytes;
    }
    if (total > SAMPLE_MAX_TOOL_DEFINITIONS_BYTES) return `tools: at most ${SAMPLE_MAX_TOOL_DEFINITIONS_BYTES} bytes of definitions together.`;
    return null;
  }
  function normalizeSampleCache(cache, hasTools) {
    if (hasTools) return cache === void 0 || cache === false ? { cache: false } : { problem: "cache: a call with tools is never cached; leave cache out." };
    if (cache === void 0 || cache === true) return { cache: { gcTime: SAMPLE_CACHE_DEFAULT_MS } };
    if (cache === false) return { cache: false };
    if (!isRecord(cache)) return { problem: "cache: true, false, or {gcTime?, refresh?}." };
    for (const key of Object.keys(cache)) if (key !== "gcTime" && key !== "refresh") return { problem: `cache.${key}: not an option (gcTime, refresh).` };
    let gcTime = SAMPLE_CACHE_DEFAULT_MS;
    if (cache.gcTime !== void 0) {
      if (typeof cache.gcTime !== "number" || !Number.isFinite(cache.gcTime) || cache.gcTime <= 0) return { problem: "cache.gcTime: a finite number of ms above 0 (cache: false turns caching off)." };
      gcTime = Math.min(cache.gcTime, SAMPLE_CACHE_MAX_MS);
    }
    if (cache.refresh !== void 0 && typeof cache.refresh !== "boolean") return { problem: "cache.refresh: true or false." };
    return { cache: cache.refresh ? { gcTime, refresh: true } : { gcTime } };
  }
  function parseSampleJson(text) {
    const attempt = (s) => {
      try {
        return { ok: true, value: JSON.parse(s) };
      } catch {
        return null;
      }
    };
    const whole = text.trim();
    if (!whole) return { ok: false };
    const direct = attempt(whole);
    if (direct) return direct;
    const fences = [...whole.matchAll(/```[^\n`]*\n([\s\S]*?)```/g)];
    if (fences.length === 1) {
      const fenced = attempt(fences[0][1].trim());
      if (fenced) return fenced;
    }
    if (fences.length > 1) return { ok: false };
    const starts = [whole.indexOf("{"), whole.indexOf("[")].filter((i) => i >= 0);
    const end = Math.max(whole.lastIndexOf("}"), whole.lastIndexOf("]"));
    if (!starts.length || end < 0) return { ok: false };
    const start = Math.min(...starts);
    if (end <= start) return { ok: false };
    return attempt(whole.slice(start, end + 1)) ?? { ok: false };
  }

  // packages/server-sdk/src/frame/client/sample-images.ts
  var SAMPLE_IMAGE_STEPS = [1, 0.75, 0.5, 0.35];
  var SAMPLE_IMAGE_PHOTO = [0.85, 0.72, 0.6];
  var SAMPLE_IMAGE_KEEPABLE = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  function imageByteBudget(count) {
    return Math.min(SAMPLE_IMAGE_MAX_BYTES, Math.floor(SAMPLE_IMAGES_MAX_TOTAL_BYTES / Math.max(1, count)));
  }
  function imageInputProblem(width, height) {
    if (!(width > 0 && height > 0)) return "it has no pixels";
    if (Math.max(width, height) > SAMPLE_MAX_IMAGE_INPUT_SIDE) return `it is over ${SAMPLE_MAX_IMAGE_INPUT_SIDE} pixels on a side`;
    if (width * height > SAMPLE_MAX_IMAGE_INPUT_PIXELS) return `it is over ${SAMPLE_MAX_IMAGE_INPUT_PIXELS} pixels`;
    return null;
  }
  function imageScale(width, height) {
    return Math.min(1, Math.sqrt(SAMPLE_IMAGE_TARGET_PIXELS / (width * height)), SAMPLE_IMAGE_MAX_SIDE / Math.max(width, height));
  }
  function scaledSize(width, height, scale) {
    const w = Math.max(1, Math.min(SAMPLE_IMAGE_MAX_SIDE, Math.round(width * scale)));
    const h = Math.max(1, Math.min(SAMPLE_IMAGE_MAX_SIDE, Math.round(height * scale)));
    return { width: w, height: h };
  }
  function keepsAsPicked(type, bytes, width, height, budget, rotated) {
    return SAMPLE_IMAGE_KEEPABLE.has(type) && imageScale(width, height) >= 1 && bytes <= budget && !rotated;
  }
  function imageAttempts(width, height, alpha) {
    const first = imageScale(width, height);
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const step of SAMPLE_IMAGE_STEPS) {
      const size = scaledSize(width, height, first * step);
      const key = `${size.width}x${size.height}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (alpha) {
        out.push({ ...size, type: "image/png" }, { ...size, type: "image/webp", quality: 0.9 }, { ...size, type: "image/webp", quality: 0.75 });
      } else {
        for (const quality of SAMPLE_IMAGE_PHOTO) out.push({ ...size, type: "image/jpeg", quality });
      }
    }
    return out;
  }
  function jpegRotated(bytes) {
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216) return false;
    let at = 2;
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 255) return false;
      const marker = bytes[at + 1];
      if (marker === 218 || marker === 217) return false;
      const length = bytes[at + 2] << 8 | bytes[at + 3];
      if (length < 2) return false;
      if (marker === 225 && at + 10 <= bytes.length && String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === "Exif") {
        return exifOrientation(bytes.subarray(at + 10, Math.min(bytes.length, at + 2 + length))) > 1;
      }
      at += 2 + length;
    }
    return false;
  }
  function exifOrientation(tiff) {
    if (tiff.length < 8) return 1;
    const little = tiff[0] === 73 && tiff[1] === 73;
    if (!little && !(tiff[0] === 77 && tiff[1] === 77)) return 1;
    const u16 = (i) => i + 2 > tiff.length ? 0 : little ? tiff[i] | tiff[i + 1] << 8 : tiff[i] << 8 | tiff[i + 1];
    const u32 = (i) => i + 4 > tiff.length ? 0 : little ? u16(i) + u16(i + 2) * 65536 : u16(i) * 65536 + u16(i + 2);
    const dir = u32(4);
    const entries = u16(dir);
    for (let i = 0; i < entries; i++) {
      const entry = dir + 2 + i * 12;
      if (entry + 12 > tiff.length) return 1;
      if (u16(entry) === 274) return u16(entry + 8) || 1;
    }
    return 1;
  }
  async function headOf(blob) {
    return new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  }
  async function prepareImage(blob, budget, codec) {
    const rotated = blob.type === "image/jpeg" && jpegRotated(await headOf(blob));
    if (!codec) {
      if (SAMPLE_IMAGE_KEEPABLE.has(blob.type) && blob.size <= budget && !rotated) return { blob, kept: true };
      return { problem: `it is ${blob.size} bytes, over the ${budget} this call allows, and this page cannot downsize images` };
    }
    let image;
    try {
      image = await codec.decode(blob);
    } catch (error) {
      return { problem: `it could not be decoded (${error?.message ?? error})` };
    }
    try {
      const tooBig = imageInputProblem(image.width, image.height);
      if (tooBig) return { problem: tooBig };
      if (keepsAsPicked(blob.type, blob.size, image.width, image.height, budget, rotated)) return { blob, kept: true };
      let drawn = null;
      let alpha = null;
      const first = scaledSize(image.width, image.height, imageScale(image.width, image.height));
      if (blob.type !== "image/jpeg") {
        drawn = { key: `${first.width}x${first.height}`, image: await image.draw(first.width, first.height) };
        alpha = drawn.image.alpha;
      }
      for (const attempt of imageAttempts(image.width, image.height, alpha === true)) {
        const key = `${attempt.width}x${attempt.height}`;
        if (!drawn || drawn.key !== key) drawn = { key, image: await image.draw(attempt.width, attempt.height) };
        const out = await drawn.image.encode(attempt.type, attempt.quality);
        if (out && out.type === attempt.type && out.size > 0 && out.size <= budget) return { blob: out, kept: false };
      }
      return { problem: `it could not be made smaller than ${budget} bytes` };
    } finally {
      image.close();
    }
  }
  function browserImageCodec() {
    const g = globalThis;
    if (typeof g.createImageBitmap !== "function") return null;
    const hasOffscreen = typeof g.OffscreenCanvas === "function";
    if (!hasOffscreen && !g.document?.createElement) return null;
    const canvasOf = (w, h) => {
      if (hasOffscreen) return new g.OffscreenCanvas(w, h);
      const c = g.document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    };
    return {
      async decode(blob) {
        const bitmap = await g.createImageBitmap(blob, { imageOrientation: "from-image" });
        return {
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
          async draw(width, height) {
            const canvas = canvasOf(width, height);
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) throw new Error("no 2d canvas");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(bitmap, 0, 0, width, height);
            let alpha = false;
            try {
              const data = ctx.getImageData(0, 0, width, height).data;
              for (let i = 3; i < data.length; i += 4) {
                if (data[i] !== 255) {
                  alpha = true;
                  break;
                }
              }
            } catch {
              alpha = true;
            }
            return {
              alpha,
              encode: (type, quality) => {
                if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality }).catch(() => null);
                return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
              }
            };
          }
        };
      }
    };
  }

  // packages/server-sdk/src/frame/client/sample.ts
  (() => {
    "use strict";
    const register = window.__openArtifactsSample;
    if (typeof register !== "function") return;
    const OPTIONS = /* @__PURE__ */ new Set(["onText", "signal", "tools", "images", "modelTier", "model", "effort", "fast", "cache", "webSearch"]);
    const TIERS = /* @__PURE__ */ new Set([...MODEL_TIERS, "inherit"]);
    const EFFORTS = /* @__PURE__ */ new Set(["low", "medium", "high"]);
    const CODES = new Set(SAMPLE_ERROR_CODES);
    const MEDIA_TYPES = new Set(SAMPLE_IMAGE_MEDIA_TYPES);
    const LIMITS_MS = 2e4;
    const NO_SEARCH = 'option "webSearch" ignored: not available in this view';
    const utf82 = new TextEncoder();
    const noted = /* @__PURE__ */ new Set();
    const isRecord2 = (v) => typeof v === "object" && v !== null;
    const bytesOf = (text) => utf82.encode(text).length;
    function note(text) {
      if (noted.has(text)) return;
      noted.add(text);
      console.warn(`openArtifacts.sample: ${text}`);
    }
    function failure(code, message, text) {
      return text ? { code, message, text } : { code, message };
    }
    const isPlain = (v) => {
      if (!isRecord2(v) || Array.isArray(v)) return false;
      const proto = Object.getPrototypeOf(v);
      return proto === null || proto === Object.prototype;
    };
    const isSignal = (v) => typeof AbortSignal !== "undefined" && v instanceof AbortSignal;
    const isBlob = (v) => typeof Blob !== "undefined" && v instanceof Blob;
    function prepare(input, given, json, aborted, images, webSearch, refused) {
      if (given !== void 0 && given !== null && !isPlain(given)) {
        return failure("invalid_request", "options: a plain object such as {onText, signal, modelTier}.");
      }
      const options = given ?? {};
      const unknown = Object.keys(options).filter((k) => !OPTIONS.has(k));
      if (unknown.length) note(`${unknown.map((k) => `options.${k}`).join(", ")} ${unknown.length > 1 ? "are not options" : "is not an option"}; ignored.`);
      let signal = null;
      if (options.signal !== void 0) {
        if (!isSignal(options.signal)) {
          const controller = isRecord2(options.signal) && isSignal(options.signal.signal);
          return failure("invalid_request", controller ? "options.signal: pass controller.signal, not the AbortController." : "options.signal: an AbortSignal.");
        }
        signal = options.signal;
        if (signal.aborted) {
          if (aborted) note("the signal passed was already aborted, so the call was cancelled: create a new AbortController for each call.");
          return failure("cancelled", "The signal was aborted before the call was sent.");
        }
      }
      if (options.onText !== void 0 && typeof options.onText !== "function") return failure("invalid_request", "options.onText: a function.");
      const modelTier = options.modelTier === void 0 ? "default" : options.modelTier;
      if (typeof modelTier !== "string" || !TIERS.has(modelTier)) return failure("invalid_request", 'options.modelTier: "default", "complex", "quick" or "inherit".');
      const inputProblem = sampleInputProblem(input);
      if (inputProblem) return failure("invalid_request", inputProblem);
      if (sampleInputBytes(input) > SAMPLE_MAX_PROMPT_BYTES) return failure("prompt_too_large", `input: at most ${SAMPLE_MAX_PROMPT_BYTES} bytes of text.`);
      const wire = {};
      const tools = /* @__PURE__ */ new Map();
      if (options.tools !== void 0) {
        const toolsProblem = sampleToolsProblem(options.tools);
        if (toolsProblem) return failure("invalid_request", toolsProblem);
        const list = options.tools;
        for (let i = 0; i < list.length; i++) {
          const tool = list[i];
          if (typeof tool.execute !== "function") return failure("invalid_request", `tools[${i}].execute: a function, run here when the model calls the tool.`);
          const spec = { name: tool.name, description: tool.description };
          if (tool.inputSchema !== void 0) spec.inputSchema = JSON.parse(JSON.stringify(tool.inputSchema));
          tools.set(spec.name, { spec, execute: tool.execute });
        }
        if (tools.size) wire.tools = [...tools.values()].map((t) => t.spec);
      }
      const cache = normalizeSampleCache(options.cache, tools.size > 0);
      if ("problem" in cache) return failure("invalid_request", cache.problem);
      wire.cache = cache.cache;
      if (options.model !== void 0) {
        if (modelTier === "inherit") note('options.model is ignored with modelTier "inherit".');
        else if (typeof options.model === "string" && options.model.trim()) wire.model = options.model.trim();
        else note("options.model: a model id string; ignored.");
      }
      if (options.effort !== void 0) {
        if (typeof options.effort === "string" && EFFORTS.has(options.effort)) wire.effort = options.effort;
        else note('options.effort: "low", "medium" or "high"; ignored.');
      }
      if (options.fast !== void 0 && options.fast !== null) {
        if (options.fast === "auto" || options.fast === false) wire.fast = options.fast;
        else note('options.fast: "auto" or false; ignored.');
      }
      if (json) wire.format = "json";
      if (options.webSearch) {
        if (!webSearch) note(NO_SEARCH);
        else if (options.webSearch !== true) note('option "webSearch" ignored: use true or false');
        else if (tools.size) return failure("invalid_request", SAMPLE_SEARCH_WITH_TOOLS);
        else wire.webSearch = true;
      }
      let blobs = [];
      if (options.images !== void 0) {
        const given2 = options.images;
        if (isBlob(given2)) blobs = [given2];
        else if (Array.isArray(given2)) blobs = given2.slice();
        else if (isRecord2(given2) && typeof given2.length === "number") blobs = Array.from(given2);
        else return failure("invalid_request", "options.images: a Blob or File, or a list of them.");
        for (let i = 0; i < blobs.length; i++) if (!isBlob(blobs[i])) return failure("invalid_request", `options.images[${i}]: a Blob or File.`);
        if (blobs.length && !images) return failure("images_unavailable", "This page cannot send images: its declaration needs capabilities: {sample: {images: true}}.");
        if (blobs.length > SAMPLE_MAX_IMAGES) {
          refused(blobs.length);
          return failure("image_rejected", `At most ${SAMPLE_MAX_IMAGES} images per call.`);
        }
        for (let i = 0; i < blobs.length; i++) {
          const blob = blobs[i];
          if (!MEDIA_TYPES.has(blob.type)) return failure("image_rejected", `options.images[${i}]: ${blob.type || "an untyped file"} is not one of ${SAMPLE_IMAGE_MEDIA_TYPES.join(", ")}.`);
          if (blob.size > SAMPLE_MAX_IMAGE_INPUT_BYTES) return failure("image_rejected", `options.images[${i}]: over ${SAMPLE_MAX_IMAGE_INPUT_BYTES} bytes.`);
        }
      }
      return {
        input,
        modelTier,
        options: wire,
        images: blobs,
        tools,
        onText: typeof options.onText === "function" ? options.onText : null,
        signal
      };
    }
    async function base64Of(blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let out = "";
      for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      return btoa(out);
    }
    async function wireImages(blobs) {
      const budget = imageByteBudget(blobs.length);
      const codec = browserImageCodec();
      const prepared = await Promise.all(blobs.map((blob) => prepareImage(blob, budget, codec)));
      const out = [];
      for (let i = 0; i < prepared.length; i++) {
        const p = prepared[i];
        if ("problem" in p) return failure("image_rejected", `options.images[${i}]: ${p.problem}.`);
        out.push({ mediaType: p.blob.type, data: await base64Of(p.blob) });
      }
      return out;
    }
    function encodeResult(name, value) {
      const tooLarge = (bytes2) => {
        note(`tool ${name} returned ${bytes2} bytes; at most ${SAMPLE_MAX_TOOL_RESULT_BYTES} go back to the model.`);
        return { content: `Error: result too large (${bytes2} bytes, at most ${SAMPLE_MAX_TOOL_RESULT_BYTES}); return less.`, isError: true };
      };
      if (typeof value === "string") {
        const bytes2 = bytesOf(value);
        return bytes2 > SAMPLE_MAX_TOOL_RESULT_BYTES ? tooLarge(bytes2) : { content: value };
      }
      if (value === void 0) return { content: "(no return value)" };
      let text;
      try {
        text = JSON.stringify(value);
      } catch (error) {
        note(`tool ${name} returned a value that is not JSON (${error?.message ?? error}).`);
      }
      if (text === void 0) return { content: "Error: the result cannot be sent as JSON; return a string or plain data.", isError: true };
      const bytes = bytesOf(text);
      return bytes > SAMPLE_MAX_TOOL_RESULT_BYTES ? tooLarge(bytes) : { content: text };
    }
    function thrownResult(name, error) {
      console.warn(`openArtifacts: page tool ${name} threw:`, error);
      const message = isRecord2(error) && typeof error.message === "string" ? error.message : String(error);
      let content = `Error: ${message}`;
      while (bytesOf(content) > SAMPLE_MAX_TOOL_RESULT_BYTES) content = content.slice(0, Math.floor(content.length * 0.9));
      return { content, isError: true };
    }
    function sourcesOf(given) {
      return given.flatMap((s) => isRecord2(s) && typeof s.title === "string" && typeof s.url === "string" && /^https?:\/\//i.test(s.url) ? [{ url: s.url, title: s.title }] : []);
    }
    register((host) => {
      const running = /* @__PURE__ */ new Set();
      function call(input, options, json, aborted) {
        return new Promise((resolve, reject) => {
          if (!host.framed) return reject(failure("capability_disabled", "This page is not inside its frame shell."));
          const { images, webSearch } = host.config();
          const ready = prepare(input, options, json, aborted, images === true, webSearch === true, (count) => host.send(host.id(), "imagesRefused", [count], false));
          if ("code" in ready) return reject(ready);
          const { signal, onText, tools } = ready;
          let id = null;
          let settled = false;
          let text = "";
          let shown = "";
          let lastRound = 0;
          let timer = null;
          const toolControllers = /* @__PURE__ */ new Set();
          const stopTimer = () => {
            if (timer) clearTimeout(timer);
            timer = null;
          };
          const settle = () => {
            if (settled) return false;
            settled = true;
            stopTimer();
            if (id) host.route(id, null);
            running.delete(entry);
            signal?.removeEventListener("abort", onAbort);
            for (const c of toolControllers) c.abort(new Error("The sample call ended."));
            toolControllers.clear();
            return true;
          };
          const fail = (error) => {
            if (settle()) reject(error);
          };
          const withText = (code, message) => failure(code, message, shown || void 0);
          const end = (code, message, tell) => {
            if (settled) return;
            if (tell && id) host.send(host.id(), "cancelCall", [id], false);
            fail(withText(code, message));
          };
          const entry = { end };
          function onAbort() {
            end("cancelled", "The call was cancelled.", true);
          }
          signal?.addEventListener("abort", onAbort);
          running.add(entry);
          const arm = (ms) => {
            stopTimer();
            timer = setTimeout(() => end("upstream_error", "sample did not answer in time.", true), ms);
          };
          const deliver = (update) => {
            if (settled || !onText || signal?.aborted) return;
            try {
              const out = onText(update);
              if (isRecord2(out) && typeof out.then === "function") {
                out.then(void 0, (error) => console.error("openArtifacts.sample: onText rejected:", error));
              }
            } catch (error) {
              console.error("openArtifacts.sample: onText threw:", error);
            }
          };
          const show = () => {
            if (!text.trim() || text.length <= shown.length) return;
            const delta = text.slice(shown.length);
            shown = text;
            deliver({ text, delta });
          };
          const runTools = (calls) => {
            const list = Array.isArray(calls) ? calls.filter((c) => isRecord2(c) && typeof c.id === "string" && typeof c.name === "string") : [];
            stopTimer();
            lastRound = text.length;
            const runOne = (c) => new Promise((done2) => {
              const tool = tools.get(c.name);
              if (!tool) {
                note(`the model called ${c.name}, which is not in this call's tools.`);
                const offered = [...tools.keys()].join(", ") || "none";
                done2({ id: c.id, content: `Error: no tool named "${c.name.slice(0, 128)}"; this call offers: ${offered}.`, isError: true });
                return;
              }
              const controller = new AbortController();
              toolControllers.add(controller);
              let over = false;
              const finish = (result) => {
                if (over) return;
                over = true;
                clearTimeout(limit);
                toolControllers.delete(controller);
                done2({ id: c.id, ...result });
              };
              const limit = setTimeout(() => {
                controller.abort(new Error(`${c.name} took over ${SAMPLE_TOOL_EXECUTE_MS / 1e3} s.`));
                finish({ content: `Error: ${c.name} did not finish within ${SAMPLE_TOOL_EXECUTE_MS / 1e3} s.`, isError: true });
              }, SAMPLE_TOOL_EXECUTE_MS);
              controller.signal.addEventListener("abort", () => clearTimeout(limit), { once: true });
              let out;
              try {
                out = tool.execute(isRecord2(c.input) && !Array.isArray(c.input) ? c.input : {}, { signal: controller.signal });
              } catch (error) {
                finish(thrownResult(c.name, error));
                return;
              }
              Promise.resolve(out).then(
                (value) => finish(encodeResult(c.name, value)),
                (error) => finish(thrownResult(c.name, error))
              );
            });
            void Promise.all(list.map(runOne)).then((results) => {
              if (settled || !id) return;
              if (!host.send(host.id(), "toolResults", [id, results], false)) return end("upstream_error", "The tool results could not be sent.", true);
              arm(host.budget());
            });
          };
          const done = (result) => {
            if (!isRecord2(result) || typeof result.text !== "string") return fail(withText("upstream_error", "The answer was not one."));
            const final = result.text;
            if (!final.trim()) return fail(failure("empty_completion", "The model wrote no text."));
            if (!final.startsWith(shown)) return fail(withText("upstream_error", "The answer does not continue what had streamed."));
            if (final.length > shown.length) {
              text = final;
              show();
              if (settled) return;
            }
            const truncated = result.truncated === true;
            if (ready.options.webSearch && !Array.isArray(result.sources)) note(NO_SEARCH);
            if (json) {
              if (truncated) return fail(failure("invalid_json", "The reply was cut short before its JSON was complete.", final));
              const from = typeof result.jsonFrom === "number" ? result.jsonFrom : lastRound;
              const parsed = parseSampleJson(from > 0 && from <= final.length ? final.slice(from) : final);
              if (!parsed.ok) return fail(failure("invalid_json", "The reply holds no JSON value.", final));
              if (settle()) resolve(parsed.value);
              return;
            }
            const tier = typeof result.modelTierApplied === "string" && MODEL_TIERS.includes(result.modelTierApplied) ? result.modelTierApplied : "default";
            const out = { text: final, truncated, modelTierApplied: tier };
            if (typeof result.modelApplied === "string") out.modelApplied = result.modelApplied;
            if (ready.options.webSearch && Array.isArray(result.sources)) out.sources = sourcesOf(result.sources);
            if (settle()) resolve(out);
          };
          const failed = (error) => {
            const e = isRecord2(error) ? error : {};
            const code = typeof e.code === "string" && CODES.has(e.code) ? e.code : "upstream_error";
            const message = typeof e.message === "string" && e.message ? e.message : code;
            const partial = code === "refused" ? void 0 : typeof e.text === "string" ? e.text : shown || void 0;
            fail(failure(code, message, partial));
          };
          const onMessage = (d) => {
            if (settled) return;
            if (d.__frame_cap_ack === true) return arm(SAMPLE_ACKED_WAIT_MS);
            if (d.__frame_cap_p === true) {
              const p = isRecord2(d.p) ? d.p : {};
              if (p.type === "text" && typeof p.text === "string") {
                arm(host.budget());
                if (!p.text) return;
                text += p.text;
                show();
              } else if (p.type === "tool_use") runTools(p.calls);
              return;
            }
            if (d.__frame_cap_r === true) {
              if (d.error != null) failed(d.error);
              else done(d.result);
            }
          };
          const send = (options2) => {
            if (settled) return;
            if (signal?.aborted) return fail(failure("cancelled", "The call was cancelled before it was sent."));
            id = host.id();
            host.route(id, onMessage);
            arm(host.budget());
            if (!host.send(id, "sample", [ready.input, ready.modelTier, options2], true)) fail(failure("upstream_error", "The call could not be sent."));
          };
          if (!ready.images.length) {
            queueMicrotask(() => send(ready.options));
            return;
          }
          wireImages(ready.images).then(
            (images2) => Array.isArray(images2) ? send({ ...ready.options, images: images2 }) : fail(images2),
            (error) => fail(failure("image_rejected", `An image could not be read (${error?.message ?? error}).`))
          );
        });
      }
      function limits() {
        return new Promise((resolve, reject) => {
          if (!host.framed) return reject(failure("capability_disabled", "This page is not inside its frame shell."));
          const id = host.id();
          const timer = setTimeout(() => {
            host.route(id, null);
            reject(failure("upstream_error", "sample.limits did not answer in time."));
          }, LIMITS_MS);
          host.route(id, (d) => {
            if (d.__frame_cap_r !== true) return;
            clearTimeout(timer);
            host.route(id, null);
            if (d.error != null || !isRecord2(d.result)) {
              const e = isRecord2(d.error) ? d.error : {};
              return reject(failure(typeof e.code === "string" && CODES.has(e.code) ? e.code : "upstream_error", typeof e.message === "string" ? e.message : "The limits could not be read."));
            }
            const out = { ...d.result };
            if (host.config().webSearch !== true) delete out.webSearch;
            if (host.config().images !== true) delete out.images;
            else if (isRecord2(out.images)) out.images = { ...out.images, maxSide: SAMPLE_IMAGE_MAX_SIDE, maxBytes: SAMPLE_IMAGE_MAX_BYTES, maxTotalBytes: SAMPLE_IMAGES_MAX_TOTAL_BYTES };
            resolve(out);
          });
          if (!host.send(id, "limits", [], false)) {
            clearTimeout(timer);
            host.route(id, null);
            reject(failure("upstream_error", "sample.limits could not be sent."));
          }
        });
      }
      return {
        call,
        limits,
        rewired: (message) => {
          for (const r of [...running]) r.end("upstream_error", message, true);
        },
        pagehide: () => {
          for (const r of [...running]) r.end("cancelled", "The page was closed.", true);
        }
      };
    });
  })();
})();
