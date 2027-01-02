"use strict";
(() => {
  // packages/server-sdk/src/frame/client/letter-key.ts
  var LAST_LATIN_LETTER = 591;
  var typesLetter = (ev, letter) => ev.key.toLowerCase() === letter.toLowerCase() || ev.keyCode === letter.toUpperCase().charCodeAt(0) && ev.key.charCodeAt(0) > LAST_LATIN_LETTER;

  // packages/server-sdk/src/frame/client/shell/print.ts
  var READY_MS = 6e4;
  var PLAIN_READY_MS = 3e3;
  var MAX_HEIGHT = 5e5;
  var MAX_SHEETS = 500;
  var PAPER_WIDTH = { portrait: 816, landscape: 1056 };
  var PAPER_MARGIN = 32;
  var DIALOG_MS = 500;
  var OPENING_MS = 1e3;
  var LOADING_MS = 6e4;
  var LOADING_LOOK_MS = 250;
  var finite = (value) => typeof value === "number" && Number.isFinite(value) ? value : 0;
  var frameRule = (declarations) => `#stage iframe[data-printing]{${declarations}}`;
  var paperWidth = (paper) => PAPER_WIDTH[paper.isLandscape ? "landscape" : "portrait"];
  var paperWidthRule = (paper) => frameRule(`width:${paperWidth(paper)}px!important;margin-inline:auto!important`);
  function pageRule(size, isMarginless, paper) {
    const margin = isMarginless ? 0 : PAPER_MARGIN;
    if (paper && size.sheet >= size.height) return `${paper.isLandscape ? "@page{size:landscape}" : ""}${isMarginless ? "@page{margin:0}" : ""}`;
    return `@page{size:${size.width + 2 * margin}px ${Math.ceil(size.sheet) + 2 * margin}px;margin:${margin}px}`;
  }
  function sheetRules(answer, frameWidth, paper) {
    const height = Math.min(Math.ceil(finite(answer.h)), MAX_HEIGHT);
    const sheet = Math.min(Math.max(finite(answer.page), height / MAX_SHEETS), height);
    const width = paper ? paperWidth(paper) : Math.ceil(frameWidth);
    if (!(width > 0) || !(sheet > 0)) return null;
    return `${pageRule({ width, height, sheet }, paper !== void 0 && answer.bleed === true, paper)}@media print{#stage iframe:not([data-printing]){display:none}${frameRule(`display:block;height:${height - 1}px!important`)}}`;
  }
  function printedHeight(said, frameHeight) {
    const height = Math.round(finite(said));
    return height > 0 ? Math.min(Math.max(height, frameHeight), MAX_HEIGHT) : 0;
  }
  async function untilLoaded() {
    const giveUpAt = performance.now() + LOADING_MS;
    while (document.readyState !== "complete" && / (Chrome|Firefox)\//.test(navigator.userAgent) && performance.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, LOADING_LOOK_MS));
    }
  }
  var FramePrint = class {
    #host;
    #job = null;
    constructor(host) {
      this.#host = host;
    }
    /** The page is still laying itself out: another print has to wait. */
    get isBusy() {
      return this.#job !== null && !this.#job.isPrinting;
    }
    has(request) {
      return this.#job !== null && this.#job.request === request;
    }
    /** Asks the page to lay itself out for paper. `declared`: its own `print` format, with what else the command says. */
    start(request, declared) {
      this.end(false, "done");
      const frame = this.#host.frame();
      if (!frame) return this.#host.ended(request, "failed");
      const style = document.createElement("style");
      document.head.append(style);
      const timer = declared ? setTimeout(() => this.end(false, "failed"), READY_MS) : setTimeout(() => void this.#print(null), PLAIN_READY_MS);
      this.#job = { request, frame, style, timer, isReleased: false, isPrinting: false, hasOpened: false, dialog: new AbortController(), ...!declared && { paper: { isLandscape: false } } };
      this.#host.command({ ...declared ?? { plain: true }, cmd: "export", format: "print", request, sender: "viewer" });
    }
    /** The page's `__frame_print_ready`: it wants a frame as wide as paper (`narrow`), or is laid out. */
    answered(message) {
      const job = this.#job;
      if (!job || job.isPrinting || job.request !== message.request) return;
      if (message.narrow !== true) return void this.#print(message);
      if (!job.paper) return;
      job.paper = { isLandscape: message.landscape === true };
      job.frame.dataset.printing = "";
      job.style.textContent = paperWidthRule(job.paper);
    }
    /** The print is over, or did not come to be: the page goes back to the screen. */
    end(hasPrinted, how) {
      const job = this.#job;
      if (!job) return;
      this.#job = null;
      clearTimeout(job.timer);
      job.dialog.abort();
      this.#release(job, hasPrinted);
      this.#host.ended(job.request, job.hasOpened ? "done" : how);
    }
    #release(job, hasPrinted) {
      if (job.isReleased) return;
      job.isReleased = true;
      job.style.remove();
      delete job.frame.dataset.printing;
      this.#host.toPage({ __frame_print_done: true, printed: hasPrinted });
    }
    /** Prints the page on the sheets it answered. The shell's own print does without: the page as it stands. */
    async #print(answer) {
      const job = this.#job;
      if (!job) return;
      clearTimeout(job.timer);
      job.isPrinting = true;
      const { frame, paper, style } = job;
      const mayExport = await this.#host.mayExport();
      if (job !== this.#job) return;
      const rules = answer && sheetRules(answer, frame.getBoundingClientRect().width, paper);
      if (!mayExport) return this.end(false, "declined");
      if (!(rules || paper)) return this.end(false, "failed");
      if (rules) {
        frame.dataset.printing = "";
        style.textContent = rules + (paper ? paperWidthRule(paper) : "");
      } else {
        this.#release(job, false);
      }
      await untilLoaded();
      if (job !== this.#job) return;
      this.#openDialog(job);
      if (rules && paper) style.textContent = `${rules}@media print{${paperWidthRule(paper)}}`;
    }
    /** In some apps, and in a frame that may open no dialogs, `print()` does nothing and does not say so. */
    #openDialog(job) {
      const { signal } = job.dialog;
      const onOpen = () => {
        job.hasOpened = true;
        this.#host.opened(job.request);
      };
      addEventListener("beforeprint", onOpen, { signal, once: true });
      addEventListener("afterprint", () => this.end(true, "done"), { signal });
      const calledAt = performance.now();
      let hasStayed = false;
      try {
        window.print();
        hasStayed = performance.now() - calledAt > DIALOG_MS;
      } catch {
      }
      setTimeout(() => {
        if (job === this.#job && !job.hasOpened) this.end(hasStayed, hasStayed ? "done" : "blocked");
      }, OPENING_MS);
    }
  };

  // packages/server-sdk/src/frame/client/shell.ts
  (() => {
    "use strict";
    const LEGACY_SHELL_PARAM = "open_artifact_shell";
    const LEGACY_ENVELOPE_KEY = "openArtifact";
    const adoptLegacyEnvelope = (data) => {
      if (!data || typeof data !== "object" || Array.isArray(data)) return data;
      const record = data;
      if (record.openArtifacts !== void 0 || typeof record[LEGACY_ENVELOPE_KEY] !== "string") return data;
      return { ...record, openArtifacts: record[LEGACY_ENVELOPE_KEY] };
    };
    const withLegacyEnvelope = (message) => ({ ...message, [LEGACY_ENVELOPE_KEY]: message.openArtifacts });
    const $ = (id) => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const LOCAL_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/;
    const askedOuter = params.get("open_artifacts_shell") || params.get(LEGACY_SHELL_PARAM) || "";
    let outerOrigin = LOCAL_ORIGIN.test(askedOuter) || (function forkOnLocalAlias(o) {
      const m = /^http:\/\/([a-z0-9.-]+)(:\d{1,5})?$/.exec(o);
      return !!m && (location.hostname.endsWith(`.type.${m[1]}`) || location.hostname.endsWith(`.frame.${m[1]}`)) && (m[2] ?? "") === (location.port ? `:${location.port}` : "");
    })(askedOuter) ? askedOuter : null;
    let outer = outerOrigin && window.parent !== window ? window.parent : null;
    const outerPending = !outer && !!askedOuter && window.parent !== window;
    const outerEarly = [];
    const loopbackOuter = () => !!outer && !!outerOrigin && LOCAL_ORIGIN.test(outerOrigin);
    const embedAsked = params.get("open_artifacts_embed") === "1";
    let embedded = embedAsked && loopbackOuter();
    const cardRead = params.get("open_artifacts_card") === "read";
    const within = embedAsked || params.has("open_artifacts_card") || params.has("open_artifacts_card_fit");
    const openPath = pageAt(params.get("path"));
    const cardHeight = () => !cardRead && !embedAsked && !session?.snapshot && loopbackOuter() && params.get("open_artifacts_card_fit") === "1";
    const client = randomId(16);
    const api = (name) => {
      const url = new URL(`api/frame/${name}`, location.href);
      if (cardRead) url.search = url.search ? `${url.search}&card=read` : "?card=read";
      return url.href;
    };
    const CHROME_PROTOCOL = 1;
    const STALE_MESSAGE = "not run: the artifact was updated";
    const UNDECLARED_MESSAGE = "the version this view runs does not declare it";
    const DEFAULT_CAP_BUDGETS = { mcp: { callTool: 13e4 }, sample: { sample: 33e4 }, endpoints: { fetch: 13e4 }, assets: { upload: 27e4 } };
    const ACKED = /* @__PURE__ */ new Set(["assets.upload", "comments.sendToAgent", "room.sendToAgentSession", "artifact.publish"]);
    const SNAPSHOT_READY_S = 8;
    const SNAPSHOT_HOLD_MS = 5e3;
    const RELOAD_CAPTURE_MS = 250;
    const HOT_SNAPSHOT_MS = 1500;
    const COMPOSING_MS = 1750;
    const LAST_SHOWN_MS = 6e3;
    const HOT_VERDICT_MS = 2e3;
    const BLOCKED_NOTICE_MS = 5e3;
    const COMMENT_SHORTCUT = { id: "toggle_comment_mode", key: "KeyC", alt: true, skipInEditable: true };
    const isMac = /^(?:Mac|iP)/.test(navigator.platform);
    const PRINT_SHORTCUT = { id: "print", key: "p", ...isMac ? { meta: true } : { ctrl: true } };
    const MAX_EMBED_INPUT_BYTES = 262144;
    const MAX_EMBED_EMIT_BYTES = 65536;
    const MAX_EMBED_HEIGHT = 1e5;
    const MAX_EMBEDS = 12;
    const MAX_EMBED_RECT = 1e6;
    const ARTIFACT_ID = /^art_[0-9a-z]{10,40}$/;
    let session = null;
    let frame = null;
    let leaving = null;
    let drawn = false;
    let shownTimer;
    let pageWin = null;
    let contentOrigin = "";
    let ver = "";
    let gen = 1;
    let ready = false;
    let readyTimer = null;
    let revealHeld = false;
    let revealed = false;
    let connected = false;
    let peers = [];
    const subs = /* @__PURE__ */ new Map();
    const rerun = /* @__PURE__ */ new Set();
    let rerunTimer = null;
    const pageTab = (() => {
      const key = "open-artifacts:tab";
      try {
        const have = sessionStorage.getItem(key);
        if (have && /^[0-9a-z]{1,32}$/.test(have)) return have;
        const made = randomId(10).toLowerCase();
        sessionStorage.setItem(key, made);
        return made;
      } catch {
        return randomId(10).toLowerCase();
      }
    })();
    function randomId(n) {
      const a = new Uint8Array(n);
      crypto.getRandomValues(a);
      return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[b % 62]).join("");
    }
    async function post(name, body) {
      const r = await fetch(api(name), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
      const out = await r.json().catch(() => ({ error: { code: "upstream_error", message: `HTTP ${r.status}` } }));
      if (!r.ok && !out.error) out.error = { code: "upstream_error", message: `HTTP ${r.status}` };
      return out;
    }
    async function cap(capName, method, arg, own = false) {
      const receiver = capName === "comments" && (method === "create" || method === "reply") ? comments.registration : null;
      const out = await post("cap", { cap: capName, method, args: [arg], client, brokerGen: gen, ...own ? { shell: true } : {} });
      if (out.error) throw out.error;
      if (receiver) reportPosted(receiver, out.result?.threadId);
      return out.result;
    }
    let backoff = 500;
    let refusals = 0;
    const REFUSED_FOR_GOOD = 5;
    async function streamEnded() {
      let answer;
      try {
        answer = await fetch(api("session"), { credentials: "same-origin", cache: "no-store" });
      } catch {
        return false;
      }
      if (session?.guest && (answer.status === 401 || answer.status === 403)) {
        location.reload();
        return true;
      }
      refusals = answer.status === 401 || answer.status === 403 ? refusals + 1 : 0;
      const now = answer.ok ? await answer.json().catch(() => null) : null;
      if (!now?.ended && refusals < REFUSED_FOR_GOOD) return false;
      toOuter({ openArtifacts: "page_ended" });
      return true;
    }
    function openStream() {
      const u = new URL(api(`events?c=${client}`));
      u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      let ws;
      try {
        ws = new WebSocket(u.href, "baoyu-sse");
      } catch {
        setTimeout(openStream, backoff);
        return;
      }
      ws.onmessage = (ev) => {
        let m;
        try {
          m = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        onEvent(m);
      };
      ws.onopen = () => {
        backoff = 500;
        refusals = 0;
      };
      ws.onclose = () => {
        const had = connected;
        if (connected) {
          connected = false;
          toPage({ __frame_room_ev: true, kind: "connection", connected: false });
        }
        if (had && session?.snapshot) return;
        const again = () => {
          setTimeout(openStream, backoff);
          backoff = Math.min(backoff * 2, 1e4);
        };
        if (session?.snapshot) return again();
        void streamEnded().then((ended) => {
          if (!ended) again();
        });
      };
    }
    let permissionRead;
    async function refreshPermissions(forExport = false) {
      if (!session || session.snapshot) return false;
      let read = fetch(api("session"), { credentials: "same-origin", cache: "no-store" }).then((response) => response.ok ? response.json() : null).catch(() => null);
      permissionRead = read;
      let next = await read;
      while (read !== permissionRead) {
        if (!forExport) return false;
        read = permissionRead;
        next = await read;
      }
      if (next && session.guest && (next.me.id !== session.me.id || next.grants.join() !== session.grants.join())) {
        location.reload();
        return false;
      }
      if (!next || next.id !== session.id || next.me.id !== session.me.id) {
        if (forExport) toast("Could not confirm export permission. Try again.");
        return false;
      }
      session.agent = next.agent;
      session.canExport = next.canExport;
      if (!next.comments.available && comments.on) setMode(false);
      session.comments = next.comments;
      if (!next.comments.available) {
        views?.close();
        setList(false);
        comments.threads = [];
        threadRead++;
        pushThreads();
        setPlaced({});
      }
      views?.setThreads(comments.threads);
      sendReport();
      if (forExport && !session.canExport) toast("The owner has turned off exports for viewers.");
      return session.canExport;
    }
    function refreshSharing() {
      void refreshPermissions().then(() => refreshThreads());
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshSharing();
    });
    function onEvent(m) {
      if (m.t === "hello") {
        connected = true;
        peers = m.peers || [];
        sendRoomState();
        for (const id of subs.keys()) rerun.add(id);
        scheduleRerun();
        refreshSharing();
        if (typeof m.brokerGen === "number" && m.brokerGen !== gen) void rewired({ t: "rewired", brokerGen: m.brokerGen, caps: session?.grants ?? [], reason: "type" });
        else if (m.ver && ver && m.ver !== ver && m.ver !== deferredVer) void filesChanged(m.ver, null);
      } else if (m.t === "db") {
        const paths = Array.isArray(m.paths) ? m.paths : [];
        for (const [id, s] of subs) if (!paths.length || paths.some((p) => touches(s, p))) rerun.add(id);
        scheduleRerun();
      } else if (m.t === "room") {
        toPage({ __frame_room_ev: true, kind: "msg", topic: m.topic, data: m.data, from: m.from, by: m.by });
      } else if (m.t === "peers") {
        peers = m.peers || [];
        toPage({ __frame_room_ev: true, kind: "peers", peers });
      } else if (m.t === "files") {
        if (m.from === client) {
          ver = m.ver;
          return;
        }
        void filesChanged(m.ver, m.paths);
      } else if (m.t === "permissions") {
        refreshSharing();
      } else if (m.t === "comments") {
        void refreshThreads();
      } else if (m.t === "rewired") {
        void rewired(m);
      }
    }
    async function rewired(m) {
      gen = m.brokerGen;
      dropSamples();
      toPage({ __frame_cap_rewired: true, caps: m.caps.map((c) => c === "artifact" ? "self" : c).concat(m.caps.includes("artifact") ? ["artifact"] : []), brokerGen: gen });
      try {
        const r = await fetch(api("session"), { credentials: "same-origin" });
        if (r.ok) session = await r.json();
      } catch {
      }
      if (m.reason !== "type") return;
      await syncDevices();
      reloadPage(session?.ver ?? ver);
    }
    let filesChanges = 0;
    async function filesChanged(v, paths) {
      const n = ++filesChanges;
      if (!frameDevices.length) return updatePage(v, paths);
      const had = deviceAllow(frameDevices);
      await syncDevices();
      if (n !== filesChanges) return;
      if (deviceAllow(Object.keys(devices).filter((name) => deviceState(name) === "granted")) === had) return updatePage(v, null);
      reloadPage(v, true);
    }
    function touches(sub, docPath) {
      if (sub.kind === "doc") return sub.path === docPath;
      return docPath.split("/").slice(0, -1).join("/") === sub.path;
    }
    function scheduleRerun() {
      if (rerunTimer) return;
      rerunTimer = setTimeout(() => {
        rerunTimer = null;
        const ids = [...rerun];
        rerun.clear();
        for (const id of ids) void runSub(id);
      }, 30);
    }
    async function runSub(id) {
      const s = subs.get(id);
      if (!s) return;
      const n = ++s.gen;
      try {
        const msg = { __frame_db_ev: true, sub: id };
        if (s.kind === "doc") {
          const r = await cap("db", "get", { path: s.path });
          msg.exists = !!r.exists;
          if (r.exists) msg.data = r.data;
        } else {
          const r = await cap("db", "query", { path: s.path, spec: s.spec || {} });
          msg.docs = r.docs;
        }
        if (subs.get(id) === s && n === s.gen) toPage(msg);
      } catch (error) {
        if (subs.get(id) === s) toPage({ __frame_db_ev: true, sub: id, error });
      }
    }
    function sendRoomState() {
      toPage({ __frame_room_ev: true, kind: "connection", connected });
      toPage({ __frame_room_ev: true, kind: "peers", peers });
    }
    function toPage(msg) {
      if (!pageWin || !contentOrigin) return;
      try {
        pageWin.postMessage(msg, contentOrigin);
      } catch {
      }
    }
    const pageUrl = (v) => `${contentOrigin}/_f/${encodeURIComponent(v)}/${openPath}${location.hash}`;
    function pageAt(path) {
      if (!path || path.length > 2e3 || /[\s#\\]/.test(path)) return "";
      const folder = "http://page.invalid/folder/";
      const { href } = new URL(path.replace(/^\/+/, "./"), folder);
      return href.startsWith(folder) ? href.slice(folder.length) : "";
    }
    let devices = {};
    let deviceStates = {};
    let frameDevices = [];
    let deviceSeq = 0;
    const deviceAsks = /* @__PURE__ */ new Map();
    let deviceReload = null;
    const DEVICES_ANSWER_MS = 4e3;
    function usableDevices() {
      const declared = session?.devices;
      if (!declared || !outer || embedded || cardRead || session?.snapshot) return {};
      const policy = document.featurePolicy;
      const allowed = (feature) => {
        try {
          return policy ? policy.allowsFeature(feature) : true;
        } catch {
          return true;
        }
      };
      const nav = navigator;
      const view = window;
      const media = typeof nav.mediaDevices?.getUserMedia === "function";
      const here = {
        camera: media,
        microphone: media,
        speech: !!(view.SpeechRecognition ?? view.webkitSpeechRecognition) && allowed("microphone"),
        screenshare: typeof nav.mediaDevices?.getDisplayMedia === "function",
        geolocation: !!nav.geolocation,
        motion: !!(view.DeviceMotionEvent ?? view.DeviceOrientationEvent),
        midi: typeof nav.requestMIDIAccess === "function"
      };
      return Object.fromEntries(Object.entries(declared).filter(([name, features]) => here[name] && features.some(allowed)));
    }
    function deviceState(name) {
      return Object.hasOwn(devices, name) ? deviceStates[name] ?? "unavailable" : "unavailable";
    }
    function deviceAllow(names) {
      const features = new Set(names.flatMap((name) => devices[name] ?? []));
      return [...features].map((feature) => `; ${feature} *`).join("");
    }
    function askDevices(op, names, extra = {}, waitMs = 6e5) {
      const id = `d${++deviceSeq}`;
      return new Promise((resolve) => {
        const done = (states) => {
          clearTimeout(timer);
          deviceAsks.delete(id);
          resolve(states);
        };
        const timer = setTimeout(done, waitMs, null);
        deviceAsks.set(id, done);
        toOuter({ openArtifacts: "devices", id, op, names, ...extra });
      });
    }
    async function syncDevices() {
      devices = usableDevices();
      const names = Object.keys(devices);
      if (!names.length) {
        deviceStates = {};
        if (!embedded) toOuter({ openArtifacts: "devices", id: `d${++deviceSeq}`, op: "states", names });
        return;
      }
      const states = await askDevices("states", names, {}, DEVICES_ANSWER_MS);
      if (!states) devices = {};
      deviceStates = states ?? {};
    }
    function takeDeviceStates(states) {
      deviceStates = states;
      if (deviceReload) return;
      deviceReload = setTimeout(() => {
        deviceReload = null;
        const now = Object.keys(devices).filter((name) => deviceState(name) === "granted");
        if (!frame || deviceAllow(now) === deviceAllow(frameDevices)) return;
        const lost = frameDevices.some((name) => !now.includes(name));
        reloadPage(deferredVer ?? ver, lost);
        if (lost && leaving) {
          leaving.remove();
          leaving = null;
        }
      }, 0);
    }
    function answerDevices(m, a, gesture, reply) {
      const names = Object.keys(devices);
      const statesOf = (list) => Object.fromEntries(list.map((name) => [name, deviceState(name)]));
      if (m.method === "state") {
        if (typeof a.device === "string") reply({ result: deviceState(a.device) });
        else if (a.devices === true) reply({ result: statesOf(names) });
        else return false;
        return true;
      }
      if (m.method === "request") {
        const list = a.devices === null ? names : a.devices;
        if (!Array.isArray(list) || list.length > 32 || !list.every((name) => typeof name === "string" && name.length <= 100)) return false;
        void (async () => {
          const undecided = list.filter((name) => deviceState(name) === "prompt");
          let states = null;
          if (undecided.length) {
            toPage({ __frame_cap_ack: true, id: m.id });
            states = await askDevices("request", undecided, { gesture: gesture && document.visibilityState !== "hidden" });
          }
          reply({ result: Object.fromEntries(list.map((name) => [name, states && Object.hasOwn(devices, name) ? states[name] ?? "unavailable" : deviceState(name)])) });
          if (states) takeDeviceStates(states);
        })();
        return true;
      }
      if (m.method === "manage" && names.some((name) => name !== "screenshare")) {
        toPage({ __frame_cap_ack: true, id: m.id });
        void askDevices("manage", names, { models: !!session?.grants.includes("sample") }).then((states) => {
          reply(states ? { result: null } : { error: { code: "unavailable", message: "The Permissions panel did not open." } });
          if (states) takeDeviceStates(states);
        });
        return true;
      }
      return false;
    }
    function pageFrame(v) {
      const f = document.createElement("iframe");
      f.title = session?.title || "Artifact";
      frameDevices = Object.keys(devices).filter((name) => deviceState(name) === "granted");
      f.allow = "clipboard-read *; clipboard-write *; fullscreen *; autoplay *; translator *; language-detector *" + deviceAllow(frameDevices);
      f.referrerPolicy = "origin";
      if (session?.sandbox) f.setAttribute("sandbox", session.sandbox);
      const own = !session?.snapshot && !embedAsked && !params.has("open_artifacts_card") && window.parent === window.top;
      f.name = JSON.stringify({ tab: pageTab, ...own ? { keep: true } : {}, ...within ? { within: true } : {}, ...openPath ? { path: openPath } : {} });
      f.src = pageUrl(v);
      f.addEventListener("load", () => {
        if (f !== frame) return;
        const spoke = pageSpoke;
        if (!pageSpoke) forgetOverlays();
        pageSpoke = false;
        if (!spoke || !revealHeld) takeOver();
        dropSamples(spoke ? pageDoc : void 0);
        pageWin = f.contentWindow;
        chrome.answered = 0;
        chrome.sent = 0;
        if (activity.known) toPage({ __frame_agent_activity: true, working: activity.working });
        toOuter({ openArtifacts: "translate_status", status: { state: "idle", lang: null, usable: false }, fresh: true });
      });
      return f;
    }
    function mountPage() {
      frame = pageFrame(ver);
      $("stage").append(frame);
      armReadyTimer();
    }
    let reloads = 0;
    const captures = /* @__PURE__ */ new Map();
    let hotWants = { snapshot: false, accept: false };
    let updates = 0;
    const verdicts = /* @__PURE__ */ new Map();
    let deferredVer = null;
    function updatePage(nextVer, changed) {
      if (!frame) return;
      if (!hotWants.accept || !ready || !pageWin) return reloadPage(nextVer);
      const id = ++updates;
      let answered = false;
      const settle = (m) => {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        verdicts.delete(id);
        if (id !== updates) return;
        if (m?.verdict === "applied") {
          ver = nextVer;
          deferredVer = null;
        } else if (m?.verdict === "deferred") {
          deferredVer = nextVer;
        } else {
          reloadPage(nextVer, m?.required === "hard-reload");
        }
      };
      verdicts.set(id, settle);
      const timer = setTimeout(() => settle(null), HOT_VERDICT_MS);
      toPage({ __frame_hot_update: true, id, from: { ver }, to: { ver: nextVer }, changed, timeoutMs: HOT_VERDICT_MS - 250 });
    }
    function reloadPage(nextVer, fresh = false) {
      if (!frame) return;
      ver = nextVer;
      deferredVer = null;
      const n = ++reloads;
      if (fresh || leaving || !pageWin || !(ready || drawn)) return loadPageAgain(n);
      let went = false;
      const go = () => {
        if (went) return;
        went = true;
        captures.delete(n);
        loadPageAgain(n);
      };
      const waiting = new Set(hotWants.snapshot ? ["state", "snapshot"] : ["state"]);
      let timer = setTimeout(go, hotWants.snapshot ? HOT_SNAPSHOT_MS : RELOAD_CAPTURE_MS);
      captures.set(n, (part) => {
        if (part === "held") {
          clearTimeout(timer);
          timer = setTimeout(go, COMPOSING_MS);
          return;
        }
        waiting.delete(part);
        if (!waiting.size) go();
      });
      toPage({ __frame_hot_capture: true, gen: n, timeoutMs: HOT_SNAPSHOT_MS - 250 });
    }
    function loadPageAgain(n) {
      if (!frame || n !== reloads) return;
      const nextVer = ver;
      ready = false;
      revealed = false;
      revealHeld = false;
      drawn = false;
      clearTimeout(shownTimer);
      hotWants = { snapshot: false, accept: false };
      updates++;
      shows(null);
      subs.clear();
      closeCard();
      comments.custom = false;
      comments.registration = null;
      comments.customPins = false;
      comments.movable = false;
      comments.pageButton = false;
      setPlaced({});
      views?.setPageButton(false);
      views?.setMovable(false);
      chrome.snapshot = null;
      lastSnapshotText = "";
      printer.end(false, "failed");
      chrome.pendingExport = null;
      const last = frame;
      frame = pageFrame(nextVer);
      pageWin = null;
      pageSpoke = false;
      if (leaving) last.remove();
      else leaving = last;
      leaving.before(frame);
      armReadyTimer();
      sendReport();
    }
    function takeOver() {
      clearTimeout(shownTimer);
      if (!leaving || !frame) return;
      const focused = document.activeElement === leaving;
      leaving.remove();
      leaving = null;
      if (focused) frame.focus();
      toPage({ __frame_in_front: true });
    }
    function armReadyTimer() {
      if (readyTimer) clearTimeout(readyTimer);
      const s = Math.min(session?.snapshot ? SNAPSHOT_READY_S : Infinity, Math.max(5, Number(session?.readyTimeoutS) || 60));
      readyTimer = setTimeout(() => {
        if (!ready) showProblem("This page did not start", `It did not say it was ready within ${s} seconds.`);
      }, s * 1e3);
    }
    function shows(state) {
      if (state) document.documentElement.dataset.openArtifactsShell = state;
      else delete document.documentElement.dataset.openArtifactsShell;
    }
    function reveal() {
      if (revealed) return;
      revealed = true;
      takeOver();
      shows("revealed");
      toPage({ __frame_revealed: true });
      askForSelection();
      tellHostKeys(true);
      toPage({ __frame_size_poke: true });
    }
    const theme = () => matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const hostShown = () => outerHello?.shown !== false;
    const hostVisible = () => document.visibilityState !== "hidden" && hostShown();
    const tellVisible = () => toPage({ __frame_host_visible: { visible: hostVisible(), shown: hostShown() } });
    function initMessage() {
      const s = session;
      const capabilities = {};
      for (const c of s.grants) capabilities[c] = { config: s.configs[c] ?? {} };
      const declared = Object.keys(devices).filter((name) => deviceState(name) !== "unavailable");
      if (declared.length) capabilities.permissions = { config: { ...s.configs.permissions, devices: { declared, delegated: frameDevices } } };
      return {
        __frame_init: {
          contract: s.contract,
          changes: [],
          flags: s.flags,
          capabilities,
          usable: [...s.grants, ...Object.keys(s.stubs)],
          theme: theme(),
          hostVisible: hostVisible(),
          hostShown: hostShown(),
          inFront: !leaving,
          ...asked(),
          hostOverlays: [],
          hostSides: {},
          hostKeys: hostKeys(),
          hot: { gen: 0, phase: "final", from: null },
          capBudgets: DEFAULT_CAP_BUDGETS,
          capWants: true,
          brokerGen: gen,
          client,
          // Shown inside another page artifact: the input it gave so far (changes follow as `__frame_embed_input`).
          ...embedded ? { embed: { embedded: true, input: embedInput.value, ...embedder ? { host: embedder } : {} } } : {},
          ...cardHeight() ? { measureCard: true } : {}
        }
      };
    }
    function viewportMessage() {
      return {
        __frame_viewport: true,
        composer: { available: false, visible: false, unread: 0 },
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        bottomInset: 0,
        topInset: 0
      };
    }
    window.addEventListener("message", (ev) => {
      const m = ev.data;
      if (!m || typeof m !== "object") return;
      if (frame && ev.source === frame.contentWindow && m.boardEmbed === "port") {
        const port = ev.ports[0];
        if (port !== void 0 && window.parent !== window) {
          window.parent.postMessage({ boardEmbed: "port", ...m.want === true ? { want: true } : {} }, "*", [port]);
        }
        return;
      }
      if (frame && ev.source === frame.contentWindow && ev.origin === contentOrigin) {
        pageWin = ev.source;
        void fromPage(m, ev.userActivation?.isActive === true);
        return;
      }
      if (outer && ev.source === outer && ev.origin === outerOrigin) fromOuter(adoptLegacyEnvelope(m));
      else if (outerPending && !session && ev.source === window.parent && ev.origin === askedOuter && outerEarly.length < 50) outerEarly.push(adoptLegacyEnvelope(m));
    });
    async function fromPage(m, gesture) {
      if (m.__frame_connect === true) {
        forgetOverlays();
        pageSpoke = true;
        clearTimeout(shownTimer);
        if (leaving) shownTimer = setTimeout(takeOver, LAST_SHOWN_MS);
        toPage(initMessage());
        toPage(viewportMessage());
        tellVisible();
        selectionAsked = false;
        sendRoomState();
        sendCommentsState();
        if (comments.on) reportMode();
        void refreshThreads();
        return;
      }
      if (m.__frame_cap === true && typeof m.id === "string") return answerCap(m, gesture);
      if (m.__frame_cap_want === true) return answerWant(m);
      if (m.__frame_hot_state === true) {
        if (typeof m.gen === "number") captures.get(m.gen)?.("state");
        return;
      }
      if (m.__frame_hot_held === true) {
        if (typeof m.gen === "number") captures.get(m.gen)?.("held");
        return;
      }
      if (m.__frame_drawn === true) {
        drawn = true;
        if (!revealHeld) takeOver();
        return;
      }
      if (m.__frame_hot_snapshot === true) {
        if (typeof m.gen === "number") captures.get(m.gen)?.("snapshot");
        return;
      }
      if (m.__frame_hot_demand === true) {
        hotWants = { snapshot: m.snapshot === true, accept: m.accept === true };
        return;
      }
      if (m.__frame_hot_verdict === true) {
        if (typeof m.id === "number") verdicts.get(m.id)?.(m);
        return;
      }
      if (m.__frame_hot_restart === true) {
        reloadPage(deferredVer ?? ver, m.required === "hard-reload");
        return;
      }
      if (m.__frame_ready === true) {
        if (!ready) {
          ready = true;
          if (readyTimer) clearTimeout(readyTimer);
          hideProblem();
        }
        if (!revealHeld) reveal();
        openAskedThread();
        return;
      }
      if (m.__frame_reveal_hold === true) {
        revealHeld = true;
        setTimeout(() => {
          revealHeld = false;
          if (ready) reveal();
        }, session?.snapshot ? SNAPSHOT_HOLD_MS : 15e3);
        return;
      }
      if (m.__frame_reveal_ready === true) {
        revealHeld = false;
        if (ready) reveal();
        else if (drawn) takeOver();
        return;
      }
      if (m.__frame_flags_ask === true) return toPage({ __frame_flags: true, values: session?.flags ?? {} });
      if (m.__frame_health === true) {
        if (m.level === "error" || m.fatal) console.warn("[frame health]", m);
        return;
      }
      if (m.__frame_chrome_hello === true) return chromeHello();
      if (m.__frame_chrome_report === true) return chromeReport(m.snapshot);
      if (m.__frame_chrome_decline === true) return printer.has(m.request) ? printer.end(false, "declined") : exportEnded(m.request, "declined");
      if (m.__frame_print_ready === true) return printer.answered(m);
      if (isObj(m.__frame_markdown)) return saveMarkdown(m.__frame_markdown);
      if (isObj(m.__fr)) return reviewHeard(m.__fr);
      if (isObj(m.__ft_status)) return toOuter({ openArtifacts: "translate_status", status: m.__ft_status });
      if (isObj(m.__ft_xl)) {
        const { id, texts } = m.__ft_xl;
        if (typeof id === "number" && Array.isArray(texts)) toOuter({ openArtifacts: "translate_text", id, texts });
        return;
      }
      if (m.__open_artifacts_export_done === true) return exportEnded(m.request, "done");
      if (m.__frame_title_from_content === true && typeof m.title === "string") {
        const out = await post("title", { title: m.title, ifUnnamed: m.ifUnnamed !== false }).catch(() => null);
        if (out && out.applied) document.title = out.title;
        return;
      }
      if (m.__frame_agent_activity_ask === true) {
        if (activity.asks++ < 8) {
          activity.asked = true;
          void pollActivity();
        }
        return;
      }
      if (m.__frame_comments_request === true) return commentsRequest(m);
      if (m.__open_artifacts_comments_placed === true) {
        if (session?.comments?.available && (m.registration === void 0 || m.registration === comments.registration?.id)) onPlaced(m.map);
        return;
      }
      if (m.__frame_escape === true) return onEscape();
      if (m.__frame_bare_keys_want === true) return toPage({ __frame_bare_keys: !views?.open() && !comments.listOpen });
      if (m.__frame_anchor === true || m.type === "current_anchor") return onAnchor(m.fragment);
      if (m.__open_artifacts_console === true) {
        (m.level === "warn" ? console.warn : console.error)("[page]", String(m.text || ""));
        return;
      }
      if (m.__open_artifacts_comments_sent === true) {
        const done = sendTickets.get(m.ticket);
        if (m.pending === true) return done?.(m);
        sendTickets.delete(m.ticket);
        done?.(m);
        return;
      }
      if (m.__open_artifacts_comments_moved === true) return void onMoved(m);
      if (m.__frame_nav === true && typeof m.url === "string") return openFromPage(m);
      if (m.__frame_blocked === true) return tellBlocked(m.kind);
      if (m.__frame_host_key === true) return hostKey(m.id);
      if (typeof m.__frame_page_ring === "boolean") {
        frame?.toggleAttribute("data-page-ring", m.__frame_page_ring);
        return;
      }
      if (m.__frame_embed_size === true) return embedSize(m.height, m.fills === true);
      if (typeof m.__frame_embed_part === "boolean") return void (within && toOuter({ openArtifacts: "embed_part", found: m.__frame_embed_part }));
      if (m.__frame_page_height !== void 0) return pageHeight(m.__frame_page_height);
      if (m.__frame_embed_emit === true) return embedEmit(m.data);
      if (m.__frame_embed_escape === true) return passEscape();
      if (m.__frame_card_hello === true) return tellCardTakes();
      if (m.__frame_card_key !== void 0) return void (frameHasKeys() && toOuter({ openArtifacts: "card_key", key: m.__frame_card_key }));
      if (m.__frame_card_gesture !== void 0) return toOuter({ openArtifacts: "card_gesture", gesture: m.__frame_card_gesture });
      if (m.__frame_selected !== void 0) return offerComment(m.__frame_selected);
      if (m.__frame_embed_show === true) return showOverlay(m);
      if (m.__frame_embed_place === true) return placeOverlay(m);
      if (m.__frame_embed_drop === true) return dropOverlay(m.key);
      if (m.__frame_embed_open === true) {
        const held = overlays.get(m.key);
        if (held) openFromPage({ url: artifactAt(held.id, held.part, held.path).href, newTab: true });
        return;
      }
    }
    const askedEmbedder = params.get("open_artifacts_host") ?? "";
    const embedder = ARTIFACT_ID.test(askedEmbedder) ? askedEmbedder : "";
    const embedInput = { value: null, text: "null" };
    function jsonOf(value, max) {
      let text;
      try {
        text = JSON.stringify(value);
      } catch {
        return null;
      }
      if (typeof text !== "string" || text.length > max || text.length * 3 > max && new TextEncoder().encode(text).length > max) return null;
      return { value: JSON.parse(text), text };
    }
    function takeEmbedInput(input) {
      if (!embedded) return;
      const next = jsonOf(input === void 0 ? null : input, MAX_EMBED_INPUT_BYTES);
      if (!next || next.text === embedInput.text) return;
      embedInput.value = next.value;
      embedInput.text = next.text;
      toPage({ __frame_embed_input: true, input: next.value });
    }
    function embedSize(height, fills) {
      if (!embedded && !cardHeight()) return;
      if (height !== null && (typeof height !== "number" || !Number.isFinite(height) || height < 0 || height > MAX_EMBED_HEIGHT)) return;
      toOuter({ openArtifacts: "embed_size", height, ...height === null && fills ? { fills: true } : {} });
    }
    function embedEmit(data) {
      const json = embedded ? jsonOf(data, MAX_EMBED_EMIT_BYTES) : null;
      if (json) toOuter({ openArtifacts: "embed_emit", data: json.value });
    }
    function passEscape() {
      if (comments.on || comments.listOpen || views?.open()) return;
      if (frameHasKeys()) toOuter({ openArtifacts: "embed_escape" });
    }
    const frameHasKeys = () => frame !== null && document.activeElement === frame && document.hasFocus();
    let cardTakes = null;
    function tellCardTakes() {
      if (cardTakes) toPage({ __frame_card_takes: cardTakes });
    }
    function passFocus() {
      if (!cardTakes) return;
      setTimeout(() => {
        if (!frame || !document.hasFocus() || document.activeElement !== document.body && document.activeElement !== frame) return;
        frame.blur();
        frame.focus({ preventScroll: true });
      });
    }
    window.addEventListener("focus", passFocus);
    const EMBED_PART = /^#(?:[^\s#]{1,512}|\/[^\s#]{0,1023})$/;
    async function resolveEmbed(a) {
      if (session?.snapshot) throw { code: "snapshot", message: "A snapshot shows no embedded artifacts." };
      if (embedded) throw { code: "nested", message: "An embedded page cannot embed another artifact." };
      if (!outer) throw { code: "unsupported", message: "Embedded artifacts show only inside an Open Artifacts Shell." };
      if (!loopbackOuter() || session?.outerOrigins?.includes(outerOrigin)) return overlayEmbed(a);
      const found = await cap("embed", "resolve", { link: a.link });
      const part = typeof found?.part === "string" ? found.part : "";
      if (typeof found?.id !== "string" || !found.id || part && !EMBED_PART.test(part)) {
        throw { code: "upstream_error", message: "The artifact could not be found." };
      }
      const open = artifactAt(found.id, part, found.path);
      const url = new URL(open);
      url.search = `toolbar=0&ask=0&open_artifacts_embed=1${a.editable === false ? "&open_artifacts_card=read" : ""}`;
      if (session) url.searchParams.set("open_artifacts_host", session.id);
      if (found.path) url.searchParams.set("path", found.path);
      return { id: found.id, type: String(found.type ?? ""), title: String(found.title ?? ""), url: url.href, open: open.href };
    }
    async function openArtifact(a, gesture) {
      if (session?.snapshot) throw { code: "unsupported", message: "A snapshot opens no other artifact." };
      if (!outer) throw { code: "unsupported", message: "Another artifact opens only inside an Open Artifacts Shell." };
      if (session?.outsideLinks === false) {
        tellBlocked("link");
        throw { code: "not_permitted", message: "The page of this type opens no links." };
      }
      const activation = navigator.userActivation;
      if (!gesture && activation?.isActive !== true) throw { code: "not_permitted", message: "open() follows a click or a key press of the person." };
      const link = typeof a.link === "string" ? a.link : "";
      const found = await cap("artifacts", "info", { link });
      if (typeof found?.id !== "string" || !found.id) throw { code: "upstream_error", message: "The artifact could not be found." };
      const at = link.indexOf("#");
      const part = at < 0 ? "" : link.slice(at);
      followLink(artifactAt(found.id, EMBED_PART.test(part) ? part : "").href, true);
      return { id: found.id };
    }
    function artifactAt(id, part, path) {
      const url = new URL(`/a/${encodeURIComponent(id)}`, outerOrigin);
      if (path) url.searchParams.set("path", path);
      url.hash = part;
      return url;
    }
    const overlays = /* @__PURE__ */ new Map();
    let pageDoc = 0;
    let pageSpoke = false;
    let overlayBox = "";
    let boxWatch = null;
    let boxWatched = null;
    function overlayKey() {
      const a = new Uint8Array(16);
      crypto.getRandomValues(a);
      return Array.from(a, (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[b & 63]).join("");
    }
    async function overlayEmbed(a) {
      const full = { code: "too_many", message: `This page already shows ${MAX_EMBEDS} artifacts, the most it can.` };
      if (overlays.size >= MAX_EMBEDS) throw full;
      const doc = pageDoc;
      const found = await cap("embed", "resolve", { link: a.link });
      const part = typeof found?.part === "string" ? found.part : "";
      if (typeof found?.id !== "string" || !ARTIFACT_ID.test(found.id) || part && !EMBED_PART.test(part)) {
        throw { code: "upstream_error", message: "The artifact could not be found." };
      }
      if (doc !== pageDoc) throw { code: "upstream_error", message: "The page that asked is gone." };
      if (overlays.size >= MAX_EMBEDS) throw full;
      const key = overlayKey();
      overlays.set(key, {
        id: found.id,
        type: typeof found.type === "string" ? found.type : "",
        title: typeof found.title === "string" ? found.title : "",
        part,
        path: typeof found.path === "string" ? found.path : void 0,
        editable: a.editable !== false,
        shown: null,
        place: null
      });
      return { overlay: key };
    }
    const coordinate = (v, min) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= MAX_EMBED_RECT;
    function rectOf(v) {
      if (!v || typeof v !== "object") return null;
      const { x, y, width, height } = v;
      return coordinate(x, -MAX_EMBED_RECT) && coordinate(y, -MAX_EMBED_RECT) && coordinate(width, 0) && coordinate(height, 0) ? { x, y, width, height } : null;
    }
    function showOverlay(m) {
      const o = typeof m.key === "string" ? overlays.get(m.key) : void 0;
      const input = jsonOf(m.input === void 0 ? null : m.input, MAX_EMBED_INPUT_BYTES);
      if (!o || m.scheme !== "light" && m.scheme !== "dark" || !input) return;
      o.shown = { scheme: m.scheme, input: input.value };
      sendFrame(m.key, o);
    }
    function sendFrame(key, o) {
      if (!o.shown) return;
      toOuter({ openArtifacts: "embed_frame", key, id: o.id, type: o.type, title: o.title, part: o.part, ...o.path ? { path: o.path } : {}, editable: o.editable, scheme: o.shown.scheme, input: o.shown.input });
    }
    function resendOverlays() {
      overlayBox = "";
      for (const [key, o] of overlays) {
        sendFrame(key, o);
        if (o.shown && o.place) sendPlace(key, o.place);
      }
    }
    function placeOverlay(m) {
      const key = typeof m.key === "string" ? m.key : "";
      const o = overlays.get(key);
      const rect = rectOf(m.rect);
      const clip = m.clip === null ? null : rectOf(m.clip);
      if (!o || !rect || m.clip !== null && !clip || typeof m.inert !== "boolean") return;
      o.place = { rect, clip, inert: m.inert };
      watchPageBox();
      sendPlace(key, o.place);
    }
    function pageBox() {
      const r = frame?.getBoundingClientRect();
      return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
    }
    function sendPlace(key, place) {
      const box = pageBox();
      if (!box) return;
      overlayBox = JSON.stringify(box);
      const at = (v) => Math.max(-MAX_EMBED_RECT, Math.min(MAX_EMBED_RECT, v));
      const rect = { x: at(place.rect.x + box.x), y: at(place.rect.y + box.y), width: place.rect.width, height: place.rect.height };
      let clip = null;
      if (place.clip && !covering) {
        const left = Math.max(place.clip.x + box.x, box.x);
        const top = Math.max(place.clip.y + box.y, box.y);
        const right = Math.min(place.clip.x + place.clip.width + box.x, box.x + box.width);
        const bottom = Math.min(place.clip.y + place.clip.height + box.y, box.y + box.height);
        if (right > left && bottom > top) clip = { x: at(left), y: at(top), width: right - left, height: bottom - top };
      }
      toOuter({ openArtifacts: "embed_place", key, rect, clip, inert: place.inert });
    }
    let covering = false;
    function shellCovers() {
      return comments.on || comments.listOpen || !!views?.open() || !$("problem").hidden;
    }
    function coverChanged() {
      const now = shellCovers();
      askForSelection();
      if (now === covering) return;
      covering = now;
      if (!now) keyboardToPage();
      for (const [key, o] of overlays) if (o.place) sendPlace(key, o.place);
    }
    function replaceOverlays() {
      const box = pageBox();
      if (!box || JSON.stringify(box) === overlayBox) return;
      for (const [key, o] of overlays) if (o.place) sendPlace(key, o.place);
    }
    function watchPageBox() {
      if (typeof ResizeObserver !== "function" || !frame || boxWatched === frame) return;
      boxWatch ??= new ResizeObserver(replaceOverlays);
      boxWatch.disconnect();
      boxWatch.observe(frame);
      boxWatched = frame;
    }
    function dropOverlay(key) {
      if (typeof key !== "string" || !overlays.delete(key)) return;
      toOuter({ openArtifacts: "embed_drop", key });
    }
    function forgetOverlays() {
      pageDoc++;
      if (!overlays.size) return;
      overlays.clear();
      overlayBox = "";
      boxWatch?.disconnect();
      boxWatched = null;
      toOuter({ openArtifacts: "embed_drop", key: null });
    }
    function overlayEvent(m) {
      if (typeof m.key !== "string" || !overlays.has(m.key)) return;
      const base = { __frame_embed_event: true, key: m.key };
      let out;
      if (m.event === "hello") out = { ...base, event: "hello" };
      else if (m.event === "size") {
        if (m.height !== null && (typeof m.height !== "number" || !Number.isFinite(m.height) || m.height < 0 || m.height > MAX_EMBED_HEIGHT)) return;
        out = { ...base, event: "size", height: m.height, ...m.height === null && m.fills === true ? { fills: true } : {} };
      } else if (m.event === "emit") {
        const json = jsonOf(m.data, MAX_EMBED_EMIT_BYTES);
        if (!json) return;
        out = { ...base, event: "emit", data: json.value };
      } else if (m.event === "refused") {
        if (typeof m.reason !== "string" || !m.reason) return;
        out = { ...base, event: "refused", reason: m.reason.slice(0, 64) };
      } else if (m.event === "scroll") {
        if (!coordinate(m.dx, -MAX_EMBED_RECT) || !coordinate(m.dy, -MAX_EMBED_RECT)) return;
        out = { ...base, event: "scroll", dx: m.dx, dy: m.dy };
      } else if (m.event === "part") {
        if (typeof m.found !== "boolean") return;
        out = { ...base, event: "part", found: m.found };
      } else return;
      toPage(out);
    }
    const BLOCKED_TEXT = {
      link: "This link can’t be opened here.",
      form: "This form can’t be sent from here.",
      file: "This file can’t be opened here."
    };
    let lastBlockedNotice = 0;
    function tellBlocked(kind) {
      const text = typeof kind === "string" ? BLOCKED_TEXT[kind] : void 0;
      const now = Date.now();
      if (!text || now - lastBlockedNotice < BLOCKED_NOTICE_MS) return;
      lastBlockedNotice = now;
      toast(text);
    }
    function hostKeys() {
      return [...session?.comments?.available ? [COMMENT_SHORTCUT] : [], ...takesPrintKey() ? [PRINT_SHORTCUT] : []];
    }
    let toldHostKeys = "";
    function tellHostKeys(again = false) {
      const keys = hostKeys();
      if (!again && JSON.stringify(keys) === toldHostKeys) return;
      toldHostKeys = JSON.stringify(keys);
      toPage({ __frame_host_keys: keys });
    }
    let lastHostKey = 0;
    function hostKey(id) {
      if (id !== COMMENT_SHORTCUT.id && id !== PRINT_SHORTCUT.id || !frame || document.activeElement !== frame || !document.hasFocus() || document.fullscreenElement) return;
      const now = performance.now();
      if (now - lastHostKey < 50) return;
      lastHostKey = now;
      if (id !== PRINT_SHORTCUT.id) toggleCommentsByKey(true);
      else if (navigator.userActivation?.isActive !== false) printByKey();
    }
    function toggleCommentsByKey(fromPage2) {
      if (!session?.comments?.available) return;
      const on = !comments.on;
      setMode(on);
      if (on && fromPage2) toPage({ __frame_leave_field: true });
    }
    function isCommentShortcut(ev) {
      if (!ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return false;
      const letter = /^[ -~]$/.test(ev.key) ? ev.key.toUpperCase() : ev.keyCode >= 65 && ev.keyCode <= 90 ? String.fromCharCode(ev.keyCode) : ev.code.slice(3);
      if (letter !== "C") return false;
      const at = ev.target instanceof Element ? ev.target : null;
      return !at?.closest("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=combobox]");
    }
    let lastOpened = 0;
    function openFromPage(m) {
      const activation = navigator.userActivation;
      if (comments.on || activation?.isActive === false) return;
      if (m.windowOpen === true && !session?.sandbox) return;
      let url;
      try {
        url = new URL(m.url);
      } catch {
        return;
      }
      const inApp = /^(mailto|tel|sms):$/.test(url.protocol);
      if (!inApp && url.protocol !== "http:" && url.protocol !== "https:") return;
      if (typeof m.rawHref === "string" && m.rawHref[0] === "#" && url.origin === contentOrigin) {
        if (m.newTab === true) followLink(`${location.origin}${location.pathname}${location.search}${url.hash}`, true);
        return;
      }
      if (session?.outsideLinks === false) return tellBlocked("link");
      const now = performance.now();
      if (now - lastOpened < 50) return;
      lastOpened = now;
      url.username = "";
      url.password = "";
      followLink(url.href, !inApp);
    }
    function followLink(href, newTab) {
      const a = document.createElement("a");
      a.href = href;
      if (newTab) a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.click();
    }
    async function answerCap(m, gesture) {
      const reply = (body) => toPage({ __frame_cap_r: true, id: m.id, ...body });
      const capName = m.cap === "self" ? "artifact" : String(m.cap);
      const a = Array.isArray(m.args) && m.args[0] && typeof m.args[0] === "object" ? m.args[0] : {};
      if (m.brokerGen !== void 0 && m.brokerGen !== gen) {
        if (capName === "user") return reply({ result: null });
        return reply({ error: { code: ["db", "downloads", "files", "paste", "reads"].includes(capName) ? "unavailable" : "upstream_error", message: STALE_MESSAGE } });
      }
      if (capName === "analytics") return reply({ result: null });
      const modeClick = capName === "comments" && m.method === "compose" && !!session?.comments?.available;
      if (session && !modeClick && !session.grants.includes(capName) && !(capName in session.stubs)) {
        return reply({ error: { code: "not_granted", message: `${capName}: ${UNDECLARED_MESSAGE}` } });
      }
      if (capName === "permissions" && answerDevices(m, a, gesture, reply)) return;
      if (capName === "sample" && session?.grants.includes("sample")) return answerSample(m, reply);
      if (capName === "mcp" && session?.grants.includes("mcp")) return answerMcp(m, reply);
      if (capName === "media" && session?.grants.includes("media") && session.mediaBy === "shell") return answerMediaViaShell(m, a, reply);
      if (capName === "media" && session?.grants.includes("media")) return answerMedia(m, a, reply);
      const key = `${capName}.${m.method}`;
      if (ACKED.has(key)) toPage({ __frame_cap_ack: true, id: m.id });
      try {
        if (key === "embed.resolve") return reply({ result: await resolveEmbed(a) });
        if (key === "artifacts.open") return reply({ result: await openArtifact(a, gesture) });
        if (key === "db.subscribe") {
          if (typeof a.sub !== "string") throw { code: "invalid_argument", message: "subscribe needs an id." };
          subs.set(a.sub, { kind: a.kind === "doc" ? "doc" : "query", path: String(a.path), spec: a.spec || null, gen: 0 });
          reply({ result: {} });
          return void runSub(a.sub);
        }
        if (key === "db.unsubscribe") {
          subs.delete(a.sub);
          return reply({ result: {} });
        }
        if (key === "assets.upload") {
          if (!(a.blob instanceof Blob)) throw { code: "invalid_request", message: "upload() takes a Blob." };
          const type = String(a.type || a.blob.type || "");
          const r = await fetch(api(`upload?type=${encodeURIComponent(type)}&gen=${gen}`), { method: "POST", body: a.blob, headers: { "Content-Type": "application/octet-stream" } });
          const out = await r.json().catch(() => ({ error: { code: "upstream_error", message: `HTTP ${r.status}` } }));
          if (out.error) throw out.error;
          return reply({ result: out.result });
        }
        if (capName === "comments" && ["compose", "open", "placed", "custom", "mode"].includes(m.method)) return reply({ result: commentsUi(m.method, a) });
        if (key === "comments.sendToAgent") return reply({ result: await sendToAgent(a) });
        if (key === "room.sendToAgentSession" && a.deliver === "stage") {
          if (!await cap("room", "canSendToAgentSession", {})) throw { code: "not_permitted", message: "No agent session is available." };
          const text = typeof a.data === "string" ? a.data : JSON.stringify(a.data);
          await navigator.clipboard?.writeText(text).catch(() => {
          });
          toast("Copied for the agent session.");
          return reply({ result: { to: "clipboard" } });
        }
        const result = await cap(capName, m.method, a);
        if (capName === "comments" && ["create", "reply", "resolve", "delete", "move"].includes(m.method)) void refreshThreads();
        reply({ result });
      } catch (error) {
        const e = error ?? {};
        if (key === "downloads.check") {
          const message = e.code === "not_writer" ? e.message : "Could not confirm export permission. Try again.";
          toast(message);
          if (chrome.pendingExport) exportEnded(chrome.pendingExport.request, "failed");
          return reply({ error: { code: e.code || "unavailable", message } });
        }
        reply({ error: { ...e, code: e.code || "upstream_error", message: e.message || String(error) } });
      }
    }
    const samples = /* @__PURE__ */ new Map();
    const asking = /* @__PURE__ */ new Map();
    function showAsk() {
      let link = document.getElementById("sampleAsk");
      const url = [...asking.values()].pop();
      if (!url || session?.snapshot) {
        link?.remove();
        return;
      }
      if (!link) {
        link = document.createElement("a");
        link.id = "sampleAsk";
        link.className = "sample-ask";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Allow in Open Artifacts";
        link.title = "This page asks to use a model. Open Artifacts asks you first.";
        link.addEventListener("click", () => {
          for (const key of [...asking.keys()]) if (!samples.has(key)) asking.delete(key);
          setTimeout(showAsk);
        });
        document.body.append(link);
      }
      link.href = url;
    }
    const sampleError = (code, message) => ({ code, message });
    let declinedHere = false;
    let permissionUrl = "";
    const permissionAsks = /* @__PURE__ */ new Map();
    async function samplePermission() {
      try {
        const r = await fetch(api(`sample/state?client=${client}`), { credentials: "same-origin" });
        const out = await r.json().catch(() => null);
        if (out && typeof out.url === "string" && /^https?:\/\//i.test(out.url)) permissionUrl = out.url;
        const state = out?.state;
        if (state === "granted" || state === "denied") return state;
      } catch {
      }
      return declinedHere ? "denied" : "prompt";
    }
    function askAt(key, url) {
      if (!url) return;
      asking.set(key, url);
      showAsk();
    }
    function askOuter(id, op) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => done(null), 6e5);
        const done = (state) => {
          clearTimeout(timer);
          permissionAsks.delete(id);
          if (state === "denied" && op === "request") declinedHere = true;
          resolve(state);
        };
        permissionAsks.set(id, done);
        toOuter({ openArtifacts: "sample_permission", id, op });
      });
    }
    async function answerSample(m, reply) {
      const args = Array.isArray(m.args) ? m.args : [];
      const id = String(m.id ?? "");
      if (session?.sampleBy === "shell") return answerSampleViaShell(m, id, args, reply);
      switch (m.method) {
        case "sample":
          return runSample(id, args);
        case "toolResults": {
          reply({ result: null });
          const call = samples.get(String(args[0] ?? ""));
          if (!call || !call.sample) return;
          const out = await post("sample/tool", { sample: call.sample, round: call.round, results: Array.isArray(args[1]) ? args[1] : [] }).catch((e) => ({ error: sampleError("upstream_error", String(e?.message ?? e)) }));
          if (out?.error) call.end({ error: out.error });
          return;
        }
        case "cancelCall":
          samples.get(String(args[0] ?? ""))?.end({ error: sampleError("cancelled", "The call was cancelled.") });
          return reply({ result: null });
        case "imagesRefused":
          return reply({ result: null });
        case "state":
          return reply({ result: await samplePermission() });
        case "request": {
          const now = await samplePermission();
          if (now !== "prompt") return reply({ result: now });
          if (!outer) {
            askAt(`request:${id}`, permissionUrl);
            return reply({ result: "prompt" });
          }
          toPage({ __frame_cap_ack: true, id });
          return reply({ result: await askOuter(id, "request") });
        }
        case "manage":
          if (!outer) {
            if (!permissionUrl) await samplePermission();
            askAt(`manage:${id}`, permissionUrl);
            return reply({ result: null });
          }
          await askOuter(id, "manage");
          return reply({ result: null });
        case "limits": {
          try {
            const r = await fetch(api(`sample/limits?client=${client}`), { credentials: "same-origin" });
            const out = await r.json().catch(() => ({ error: sampleError("upstream_error", `HTTP ${r.status}`) }));
            return reply(out?.error ? { error: out.error } : r.ok ? { result: out } : { error: sampleError("upstream_error", `HTTP ${r.status}`) });
          } catch (e) {
            return reply({ error: sampleError("upstream_error", String(e?.message ?? e)) });
          }
        }
        default:
          return reply({ error: sampleError("capability_removed", `sample.${String(m.method)} is not served here.`) });
      }
    }
    async function runSample(id, args) {
      if (samples.has(id)) return;
      const controller = new AbortController();
      let over = false;
      const call = {
        controller,
        sample: null,
        round: 0,
        end: (body) => {
          if (over) return;
          over = true;
          samples.delete(id);
          if (asking.delete(id)) showAsk();
          controller.abort();
          if (body) toPage({ __frame_cap_r: true, id, ...body });
        }
      };
      samples.set(id, call);
      const unask = () => {
        if (asking.delete(id)) showAsk();
      };
      const line = (text) => {
        let ev;
        try {
          ev = JSON.parse(text);
        } catch {
          return false;
        }
        if (!ev || typeof ev !== "object") return false;
        const { t, ...rest } = ev;
        if (t === "start" && typeof ev.sample === "string") call.sample = ev.sample;
        else if (t === "wait") toPage({ __frame_cap_ack: true, id });
        else if (t === "ask" && typeof ev.url === "string" && /^https?:\/\//i.test(ev.url)) {
          toPage({ __frame_cap_ack: true, id });
          asking.set(id, ev.url);
          showAsk();
        } else if (t === "delta" && typeof ev.text === "string") {
          unask();
          toPage({ __frame_cap_p: true, id, p: { type: "text", text: ev.text } });
        } else if (t === "tool" && Array.isArray(ev.calls)) {
          unask();
          if (typeof ev.sample === "string") call.sample = ev.sample;
          call.round = Number(ev.round) || call.round + 1;
          toPage({ __frame_cap_p: true, id, p: { type: "tool_use", calls: ev.calls } });
        } else if (t === "done") {
          call.end({ result: rest });
          return true;
        } else if (t === "error") {
          if (ev.code === "not_granted") declinedHere = true;
          call.end({ error: { ...rest, code: typeof ev.code === "string" ? ev.code : "upstream_error", message: typeof ev.message === "string" ? ev.message : "The model call failed." } });
          return true;
        }
        return false;
      };
      try {
        const [input, modelTier, options] = args;
        const r = await fetch(api("sample"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input, modelTier, options: options ?? {}, client, brokerGen: gen }),
          credentials: "same-origin",
          signal: controller.signal
        });
        if (!r.ok || !r.body) {
          const out = await r.json().catch(() => null);
          return call.end({ error: out?.error ?? sampleError("upstream_error", `HTTP ${r.status}`) });
        }
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        for (; ; ) {
          const { value, done } = await reader.read();
          if (done) break;
          buffered += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffered.indexOf("\n")) >= 0) {
            const text = buffered.slice(0, at).trim();
            buffered = buffered.slice(at + 1);
            if (text && line(text)) return;
          }
        }
        buffered += decoder.decode();
        if (buffered.trim() && line(buffered.trim())) return;
        call.end({ error: sampleError("upstream_error", "The model call ended without an answer.") });
      } catch (e) {
        if (!over) call.end({ error: sampleError("upstream_error", `The model call failed: ${String(e?.message ?? e)}`) });
      }
    }
    const shellAnswers = /* @__PURE__ */ new Map();
    let shellSeq = 0;
    const sampleImagesDeclared = () => {
      const declared = session?.capabilities?.sample;
      return !!declared && typeof declared === "object" && declared.images === true;
    };
    function toShell(method, args, onEvent2) {
      const key = `s${++shellSeq}`;
      shellAnswers.set(key, (ev) => {
        if (onEvent2(ev)) shellAnswers.delete(key);
      });
      toOuter({ openArtifacts: "sample_call", id: key, method, args, images: sampleImagesDeclared() });
      return key;
    }
    function askShell(method, args) {
      return new Promise((resolve) => {
        let key = "";
        const timer = setTimeout(() => {
          shellAnswers.delete(key);
          resolve({ error: sampleError("upstream_error", "Open Artifacts did not answer.") });
        }, 6e4);
        key = toShell(method, args, (ev) => {
          clearTimeout(timer);
          if (ev?.t === "error") resolve({ error: { code: typeof ev.code === "string" ? ev.code : "upstream_error", message: typeof ev.message === "string" ? ev.message : "The call failed." } });
          else resolve({ result: ev?.value ?? null });
          return true;
        });
      });
    }
    async function answerSampleViaShell(m, id, args, reply) {
      if (!outer) {
        if (m.method === "state" || m.method === "request") return reply({ result: "prompt" });
        if (m.method === "manage" || m.method === "imagesRefused" || m.method === "toolResults" || m.method === "cancelCall") return reply({ result: null });
        return reply({ error: sampleError("capability_disabled", "sample needs this page opened in Open Artifacts on this site, where your own API key answers it.") });
      }
      switch (m.method) {
        case "sample":
          return runSampleViaShell(id, args);
        case "toolResults": {
          reply({ result: null });
          const call = samples.get(String(args[0] ?? ""));
          if (!call || !call.sample) return;
          const out = await askShell("toolResults", [call.sample, Array.isArray(args[1]) ? args[1] : []]);
          if (out.error) call.end({ error: out.error });
          return;
        }
        case "cancelCall":
          samples.get(String(args[0] ?? ""))?.end({ error: sampleError("cancelled", "The call was cancelled.") });
          return reply({ result: null });
        case "imagesRefused":
          return reply({ result: null });
        case "state": {
          const out = await askShell("state", []);
          const state = out.result === "granted" || out.result === "denied" ? out.result : declinedHere ? "denied" : "prompt";
          return reply({ result: state });
        }
        case "request": {
          const now = await askShell("state", []);
          if (now.result === "granted" || now.result === "denied") return reply({ result: now.result });
          toPage({ __frame_cap_ack: true, id });
          return reply({ result: await askOuter(id, "request") });
        }
        case "manage":
          await askOuter(id, "manage");
          return reply({ result: null });
        case "limits":
          return reply(await askShell("limits", []));
        default:
          return reply({ error: sampleError("capability_removed", `sample.${String(m.method)} is not served here.`) });
      }
    }
    function runSampleViaShell(id, args) {
      if (samples.has(id)) return;
      let over = false;
      let key = "";
      const call = {
        controller: new AbortController(),
        sample: null,
        round: 0,
        end: (body) => {
          if (over) return;
          over = true;
          samples.delete(id);
          shellAnswers.delete(key);
          if (!body || body.error?.code === "cancelled") toOuter({ openArtifacts: "sample_call", id: `${key}.x`, method: "cancel", args: [key] });
          if (body) toPage({ __frame_cap_r: true, id, ...body });
        }
      };
      samples.set(id, call);
      const [input, modelTier, options] = args;
      key = toShell("sample", [input, modelTier, options ?? {}], (ev) => {
        if (!ev || typeof ev !== "object" || over) return over;
        const { t, ...rest } = ev;
        if (t === "wait" || t === "ask") toPage({ __frame_cap_ack: true, id });
        else if (t === "delta" && typeof ev.text === "string") toPage({ __frame_cap_p: true, id, p: { type: "text", text: ev.text } });
        else if (t === "tool" && Array.isArray(ev.calls)) {
          call.round = Number(ev.round) || call.round + 1;
          toPage({ __frame_cap_p: true, id, p: { type: "tool_use", calls: ev.calls } });
        } else if (t === "done") {
          over = true;
          samples.delete(id);
          toPage({ __frame_cap_r: true, id, result: rest });
          return true;
        } else if (t === "error") {
          if (ev.code === "not_granted") declinedHere = true;
          over = true;
          samples.delete(id);
          toPage({ __frame_cap_r: true, id, error: { ...rest, code: typeof ev.code === "string" ? ev.code : "upstream_error", message: typeof ev.message === "string" ? ev.message : "The model call failed." } });
          return true;
        }
        return false;
      });
      call.sample = key;
    }
    function dropSamples(keepDoc) {
      for (const call of [...samples.values()]) call.end(null);
      for (const call of [...mediaCalls.values()]) call.end(null);
      mcpShell?.drop();
      if (keepDoc !== void 0 && mediaShell?.dropBefore) mediaShell.dropBefore(keepDoc);
      else mediaShell?.drop();
    }
    const mediaCalls = /* @__PURE__ */ new Map();
    async function mediaRead(path, reply) {
      try {
        const r = await fetch(api(path), { credentials: "same-origin" });
        const out = await r.json().catch(() => null);
        if (out && out.error) return reply({ error: out.error });
        return reply(r.ok && out ? { result: out } : { error: { code: "upstream_error", message: `HTTP ${r.status}` } });
      } catch (e) {
        return reply({ error: { code: "upstream_error", message: String(e?.message ?? e) } });
      }
    }
    async function answerMedia(m, a, reply) {
      const id = String(m.id ?? "");
      switch (m.method) {
        case "limits":
          return mediaRead("media/limits", reply);
        case "provenance":
          return mediaRead(`media/provenance?ref=${encodeURIComponent(String(a.ref ?? "").slice(0, 300))}`, reply);
        case "cancel":
          mediaCalls.get(String(a.call ?? ""))?.end({ error: { code: "cancelled", message: "The call was cancelled." } });
          return reply({ result: null });
        case "call":
          return runMedia(id, a.request);
        default:
          return reply({ error: { code: "capability_removed", message: `media.${String(m.method)} is not served here.` } });
      }
    }
    async function runMedia(id, request) {
      if (mediaCalls.has(id)) return;
      const controller = new AbortController();
      let over = false;
      const unask = () => {
        if (asking.delete(id)) showAsk();
      };
      const call = {
        end: (body) => {
          if (over) return;
          over = true;
          mediaCalls.delete(id);
          unask();
          controller.abort();
          if (body) toPage({ __frame_cap_r: true, id, ...body });
        }
      };
      mediaCalls.set(id, call);
      toPage({ __frame_cap_ack: true, id });
      const line = (text) => {
        let ev;
        try {
          ev = JSON.parse(text);
        } catch {
          return false;
        }
        if (!ev || typeof ev !== "object") return false;
        if (ev.t === "ask" && typeof ev.url === "string" && /^https?:\/\//i.test(ev.url)) {
          asking.set(id, ev.url);
          showAsk();
        } else if (ev.t === "progress" && typeof ev.done === "number") {
          unask();
          toPage({ __frame_cap_p: true, id, p: { done: ev.done, ...typeof ev.total === "number" ? { total: ev.total } : {}, ...typeof ev.note === "string" ? { note: ev.note } : {} } });
        } else if (ev.t === "done") {
          call.end({ result: ev.result });
          return true;
        } else if (ev.t === "error") {
          call.end({ error: { code: typeof ev.code === "string" ? ev.code : "upstream_error", message: typeof ev.message === "string" ? ev.message : "The media call failed.", ...typeof ev.fix === "string" ? { fix: ev.fix } : {} } });
          return true;
        }
        return false;
      };
      try {
        const r = await fetch(api("media"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client, request, brokerGen: gen }),
          credentials: "same-origin",
          signal: controller.signal
        });
        if (!r.ok || !r.body) {
          const out = await r.json().catch(() => null);
          return call.end({ error: out?.error ?? { code: "upstream_error", message: `HTTP ${r.status}` } });
        }
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        for (; ; ) {
          const { value, done } = await reader.read();
          if (done) break;
          buffered += decoder.decode(value, { stream: true });
          let at;
          while ((at = buffered.indexOf("\n")) >= 0) {
            const text = buffered.slice(0, at).trim();
            buffered = buffered.slice(at + 1);
            if (text && line(text)) return;
          }
        }
        buffered += decoder.decode();
        if (buffered.trim() && line(buffered.trim())) return;
        call.end({ error: { code: "upstream_error", message: "The media call ended without an answer." } });
      } catch (e) {
        if (!over) call.end({ error: { code: "upstream_error", message: `The media call failed: ${String(e?.message ?? e)}` } });
      }
    }
    let mediaShell = null;
    let mediaShellLoading = null;
    function loadMediaShell() {
      if (mediaShell) return Promise.resolve(mediaShell);
      if (mediaShellLoading) return mediaShellLoading;
      mediaShellLoading = new Promise((resolve) => {
        const slot = "__openArtifactsMediaShell";
        let over = false;
        const done = () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          Reflect.deleteProperty(window, slot);
          if (!mediaShell) mediaShellLoading = null;
          resolve(mediaShell);
        };
        const timer = setTimeout(done, 15e3);
        const host = {
          api: (name) => api(name),
          toPage: (msg) => toPage(msg),
          toOuter: (msg) => {
            if (!outer || !outerOrigin) return false;
            toOuter(msg);
            return true;
          },
          edits: session?.mediaEdits === true,
          doc: () => pageDoc
        };
        Object.defineProperty(window, slot, {
          configurable: true,
          value: (factory) => {
            if (!mediaShell) mediaShell = factory(host);
            done();
          }
        });
        const script = document.createElement("script");
        script.src = new URL("media-shell.js", location.href).href;
        script.async = true;
        script.addEventListener("load", done);
        script.addEventListener("error", done);
        document.head.appendChild(script);
      });
      return mediaShellLoading;
    }
    async function answerMediaViaShell(m, a, reply) {
      const mod = await loadMediaShell();
      if (!mod) return reply({ error: { code: "upstream_error", message: "The media side of this view did not load." } });
      mod.answer(m, a, reply);
    }
    let mcpShell = null;
    let mcpShellLoading = null;
    const mcpShellHost = {
      client,
      gen: () => gen,
      api: (name) => api(name),
      toPage: (msg) => toPage(msg),
      ask: (key, url) => {
        if (url) asking.set(key, url);
        else if (!asking.delete(key)) return;
        showAsk();
      }
    };
    function loadMcpShell() {
      if (mcpShell) return Promise.resolve(mcpShell);
      if (mcpShellLoading) return mcpShellLoading;
      mcpShellLoading = new Promise((resolve) => {
        const slot = "__openArtifactsMcpShell";
        let over = false;
        const done = () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          Reflect.deleteProperty(window, slot);
          if (!mcpShell) mcpShellLoading = null;
          resolve(mcpShell);
        };
        const timer = setTimeout(done, 15e3);
        Object.defineProperty(window, slot, {
          configurable: true,
          value: (factory) => {
            if (!mcpShell) mcpShell = factory(mcpShellHost);
            done();
          }
        });
        const script = document.createElement("script");
        script.src = new URL("mcp-shell.js", location.href).href;
        script.async = true;
        script.addEventListener("load", done);
        script.addEventListener("error", done);
        document.head.appendChild(script);
      });
      return mcpShellLoading;
    }
    async function answerMcp(m, reply) {
      const mod = await loadMcpShell();
      if (!mod) return reply({ error: { code: "upstream_error", message: "The connector side of this view did not load." } });
      mod.answer(m, reply);
    }
    function answerWant(m) {
      const name = typeof m.cap === "string" && /^[a-z][a-z0-9]{0,23}$/.test(m.cap) ? m.cap : null;
      if (!name || typeof m.ver !== "string" || m.ver.length < 1 || m.ver.length > 128) return;
      const c = name === "self" ? "artifact" : name;
      const granted = !!session && c !== "network" && session.grants.includes(c);
      toPage({ __frame_cap_grant: true, cap: m.cap, ver: m.ver, ...granted ? { grant: { config: session.configs[c] ?? {} } } : {}, brokerGen: gen });
    }
    const chrome = {
      snapshot: null,
      /** Hellos answered and none/pokes sent for this load. */
      answered: 0,
      sent: 0,
      lastExportAt: 0,
      /** The export the page is running; `outer` when the outer Shell asked for it (it hears the outcome). */
      pendingExport: null,
      lastActionAt: 0,
      /** What the outer Shell draws (`draws` of its last `chrome_hello`). */
      outerDraws: /* @__PURE__ */ new Set()
    };
    function hostDrawsSave() {
      return !!outer && chrome.outerDraws.has("saved");
    }
    function toPageCmd(cmd) {
      toPage({ __frame_chrome_cmd: true, ...cmd, ...hostDrawsSave() ? {} : { rows: false } });
    }
    function sendAsked() {
      if (outerHello) toPage({ __frame_asked: true, id: asked().asked });
    }
    function asked() {
      return outerHello ? { asked: typeof outerHello.asked === "string" ? outerHello.asked : null } : {};
    }
    function chromeHello() {
      if (chrome.answered >= 8) return;
      chrome.answered++;
      sendChromeAnswer();
    }
    function sendChromeAnswer() {
      if (chrome.sent >= 8) return;
      chrome.sent++;
      if (hostDrawsSave()) toPage({ __frame_chrome_poke: true, words: ["readonly"] });
      else toPage({ __frame_chrome_none: true });
    }
    const SAVED = ["saved", "saving", "unsaved", "reconnecting", "readonly"];
    const WHY = ["older_version", "agent_working", "draft_open", "comments_on", "needs_chat", "unsaved", "other"];
    const ACTION_ID = /^[a-z][a-z0-9_-]{0,31}$/;
    const FORMAT = /^[a-z0-9]{1,8}$/;
    const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
    const optBool = (v) => v === void 0 || typeof v === "boolean";
    const clampN = (v) => Math.max(0, Math.min(9999, v));
    function validateSnapshot(raw) {
      if (!isObj(raw) || raw.v !== 1) return null;
      const out = { v: 1 };
      if (raw.saved !== void 0) {
        if (!SAVED.includes(raw.saved)) return null;
        out.saved = raw.saved;
      }
      if (raw.unresolved !== void 0) {
        if (typeof raw.unresolved !== "number" || !Number.isFinite(raw.unresolved)) return null;
        out.unresolved = clampN(Math.floor(raw.unresolved));
      }
      if (raw.leaveLosesWork !== void 0) {
        if (raw.leaveLosesWork !== true) return null;
        out.leaveLosesWork = true;
      }
      if (raw.actions !== void 0) {
        if (!Array.isArray(raw.actions) || raw.actions.length > 18) return null;
        const seen = /* @__PURE__ */ new Set();
        out.actions = [];
        for (const a of raw.actions) {
          if (!isObj(a) || typeof a.id !== "string" || !ACTION_ID.test(a.id) || !optBool(a.disabled)) return null;
          if (a.why !== void 0 && !WHY.includes(a.why)) return null;
          if (seen.has(a.id)) continue;
          seen.add(a.id);
          out.actions.push({ id: a.id, ...a.disabled ? { disabled: true } : {}, ...a.why ? { why: a.why } : {} });
        }
      }
      const formats = /* @__PURE__ */ new Set();
      if (raw.exports !== void 0) {
        if (!Array.isArray(raw.exports) || raw.exports.length > 8) return null;
        out.exports = [];
        for (const x of raw.exports) {
          if (!isObj(x) || typeof x.format !== "string" || !FORMAT.test(x.format) || formats.has(x.format)) return null;
          if (!optBool(x.disabled) || !optBool(x.interactive) || !optBool(x.bundle)) return null;
          let variants;
          if (x.variants !== void 0) {
            if (!Array.isArray(x.variants) || x.variants.length > 8) return null;
            variants = [];
            for (const v of x.variants) {
              if (!isObj(v) || typeof v.id !== "string" || !ACTION_ID.test(v.id) || !optBool(v.disabled)) return null;
              variants.push({ id: v.id, ...v.disabled ? { disabled: true } : {} });
            }
          }
          formats.add(x.format);
          out.exports.push({ format: x.format, ...x.disabled ? { disabled: true } : {}, ...x.interactive ? { interactive: true } : {}, ...x.bundle ? { bundle: true } : {}, ...variants ? { variants } : {} });
        }
      }
      if (raw.handoffs !== void 0) {
        if (!Array.isArray(raw.handoffs)) return null;
        out.handoffs = [];
        for (const h of raw.handoffs) {
          if (!isObj(h) || typeof h.format !== "string" || !FORMAT.test(h.format) || formats.has(h.format) || !optBool(h.disabled)) return null;
          formats.add(h.format);
          out.handoffs.push({ format: h.format, ...h.disabled ? { disabled: true } : {} });
        }
        if (formats.size > 8) return null;
      }
      if (raw.destinations !== void 0) {
        if (!Array.isArray(raw.destinations) || raw.destinations.length > 8) return null;
        out.destinations = [];
        for (const d of raw.destinations) {
          if (!isObj(d) || typeof d.id !== "string" || !optBool(d.disabled)) return null;
          if (d.name !== void 0 && (typeof d.name !== "string" || [...d.name].length > 48 || /[\u0000-\u001f\u007f]/.test(d.name))) return null;
          out.destinations.push({ id: d.id, ...d.name !== void 0 ? { name: d.name } : {}, ...d.disabled ? { disabled: true } : {} });
        }
      }
      if (raw.shareNotice !== void 0) {
        const n = raw.shareNotice;
        if (!isObj(n) || typeof n.text !== "string" || n.text.length > 2e3 || n.tone !== "warning") return null;
        out.shareNotice = { text: n.text, tone: "warning" };
      }
      if (raw.hasContent !== void 0) {
        if (typeof raw.hasContent !== "boolean") return null;
        out.hasContent = raw.hasContent;
      }
      if (raw.ownChat !== void 0) {
        if (raw.ownChat !== true) return null;
        out.ownChat = true;
      }
      if (raw.ground !== void 0) {
        if (typeof raw.ground !== "string" || !/^#[0-9a-f]{6}$/i.test(raw.ground)) return null;
        out.ground = raw.ground;
      }
      for (const k of ["footInset", "footSlotX", "footSlotY", "footSlotW"]) {
        if (raw[k] === void 0) continue;
        if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) return null;
        out[k] = clampN(raw[k]);
      }
      return out;
    }
    let lastSnapshotText = "";
    function chromeReport(raw) {
      if (raw === null && chrome.snapshot) {
        chrome.snapshot = null;
        lastSnapshotText = "";
        sendReport();
        return;
      }
      const snap = validateSnapshot(raw);
      if (!snap) return;
      const text = JSON.stringify(snap);
      const first = chrome.snapshot === null;
      chrome.snapshot = snap;
      if (first && hostDrawsSave()) sendChromeAnswer();
      if (text === lastSnapshotText) return;
      lastSnapshotText = text;
      sendReport();
    }
    function exportItems() {
      const out = [];
      for (const x of chrome.snapshot?.exports ?? []) {
        if (x.disabled) continue;
        const label = x.format.toUpperCase();
        const live = (x.variants ?? []).filter((v) => !v.disabled);
        if (live.length) for (const v of live) out.push({ item: { label: `${label} (${v.id})` }, format: x.format, variant: v.id, ...x.interactive ? { interactive: true } : {} });
        else out.push({ item: { label, ...x.interactive ? { description: "Opens the page’s export options" } : {} }, format: x.format, ...x.interactive ? { interactive: true } : {} });
      }
      return out;
    }
    const REQUEST = /^[A-Za-z0-9_-]{16,64}$/;
    function startExport(format, variant, request, fromOuter2) {
      if (format === SHELL_PRINT && variant === void 0 && shellPrints()) return startPrint(request, fromOuter2);
      if (format === SHELL_MARKDOWN && variant === void 0 && shellPrints()) return startMarkdown(request, fromOuter2);
      const x = chrome.snapshot?.exports?.find((e) => e.format === format);
      if (!x || x.disabled) return "unsupported";
      if (variant !== void 0 && !(x.variants ?? []).some((v) => v.id === variant && !v.disabled)) return "unsupported";
      const now = Date.now();
      if (now - chrome.lastExportAt < 250 || printer.isBusy) return "busy";
      printer.end(false, "done");
      if (chrome.pendingExport && now - chrome.pendingExport.at < 5e3) return "busy";
      chrome.lastExportAt = now;
      chrome.pendingExport = { request, at: now, outer: fromOuter2 };
      if (format === SHELL_PRINT) printer.start(request, { interactive: true, ...variant ? { variant } : {} });
      else toPageCmd({ cmd: "export", format, request, interactive: true, ...variant ? { variant } : {}, sender: "viewer" });
      return "started";
    }
    async function runExport(label) {
      if (!await refreshPermissions(true)) return;
      const hit = exportItems().find((x) => x.item.label === label);
      if (hit) startExport(hit.format, hit.variant, randomId(24), false);
    }
    async function runExportFormat(c) {
      const request = typeof c.request === "string" ? c.request : "";
      if (!REQUEST.test(request)) return;
      if (!await refreshPermissions(true)) return toOuter({ openArtifacts: "chrome_export", request, state: "failed" });
      const variant = typeof c.variant === "string" ? c.variant : void 0;
      const state = typeof c.format === "string" ? startExport(c.format, variant, request, true) : "unsupported";
      toOuter({ openArtifacts: "chrome_export", request, state });
    }
    function exportEnded(request, state) {
      const pending = chrome.pendingExport;
      if (!pending || pending.request !== request) return;
      chrome.pendingExport = null;
      if (pending.outer) toOuter({ openArtifacts: "chrome_export", request: pending.request, state });
    }
    const SHELL_PRINT = "print";
    const shellPrints = () => !!frame && !chrome.snapshot?.exports?.length;
    const printer = new FramePrint({
      frame: () => frame,
      toPage,
      command: toPageCmd,
      mayExport: () => refreshPermissions(true),
      opened: (request) => {
        const pending = chrome.pendingExport;
        if (!pending?.outer || pending.request !== request) return;
        pending.outer = false;
        toOuter({ openArtifacts: "chrome_export", request, state: "done" });
      },
      ended: (request, how) => {
        if (how === "blocked") dialogsOpen = false;
        if (!chrome.pendingExport?.outer && (how === "blocked" || how === "failed")) toast(PRINT_TROUBLE[how]);
        exportEnded(request, how);
        if (how === "blocked") sendReport();
      }
    });
    function startPrint(request, fromOuter2) {
      const now = Date.now();
      if (now - chrome.lastExportAt < 250 || printer.isBusy) return "busy";
      printer.end(false, "done");
      if (chrome.pendingExport && now - chrome.pendingExport.at < 5e3) return "busy";
      chrome.lastExportAt = now;
      chrome.pendingExport = { request, at: now, outer: fromOuter2 };
      printer.start(request);
      return "started";
    }
    function pageHeight(said) {
      const height = printedHeight(said, frame?.clientHeight ?? 0);
      if (height === 0) return;
      document.documentElement.style.setProperty("--page-height", `${height}px`);
      toOuter({ openArtifacts: "page_height", height });
    }
    const PRINT_TROUBLE = {
      blocked: "Couldn’t open the print dialog here. Try again from a regular browser tab.",
      failed: "The page wasn’t ready to print. Try again."
    };
    let dialogsOpen = true;
    const takesPrintKey = () => dialogsOpen && !!frame && !!session?.canExport && !session.snapshot && !embedded && !cardRead && !document.fullscreenElement;
    function printByKey() {
      if (takesPrintKey()) startPrint(randomId(24), false);
    }
    const isPrintShortcut = (ev) => ev.metaKey === isMac && ev.ctrlKey !== isMac && !ev.shiftKey && !ev.altKey && !ev.isComposing && typesLetter(ev, PRINT_SHORTCUT.key);
    const SHELL_MARKDOWN = "md";
    const MARKDOWN_READY_MS = 2e4;
    function startMarkdown(request, fromOuter2) {
      const now = Date.now();
      if (now - chrome.lastExportAt < 250 || printer.isBusy) return "busy";
      printer.end(false, "done");
      if (chrome.pendingExport && now - chrome.pendingExport.at < 5e3) return "busy";
      chrome.lastExportAt = now;
      chrome.pendingExport = { request, at: now, outer: fromOuter2 };
      setTimeout(() => exportEnded(request, "failed"), MARKDOWN_READY_MS);
      toPage({ __frame_markdown_ask: true, request });
      return "started";
    }
    async function saveMarkdown({ request, text }) {
      const waiting = () => chrome.pendingExport?.request === request;
      if (typeof text !== "string" || !waiting()) return;
      const allowed = await refreshPermissions(true);
      if (!waiting()) return;
      if (!allowed) return exportEnded(request, "failed");
      const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(session?.title || "Artifact").replace(/[\\/:*?"<>|\n]+/g, " ").trim() || "Artifact"}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 6e4);
      exportEnded(request, "done");
    }
    const REVIEW_ANSWER_MS = 5e3;
    let reviewSeq = 0;
    const reviewWaiting = /* @__PURE__ */ new Map();
    function askPage(op, fields = {}) {
      const n = ++reviewSeq;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          reviewWaiting.delete(n);
          resolve(void 0);
        }, REVIEW_ANSWER_MS);
        reviewWaiting.set(n, (value) => {
          clearTimeout(timer);
          reviewWaiting.delete(n);
          resolve(value);
        });
        toPage({ __fr_cmd: { ...fields, op, n } });
      });
    }
    function reviewHeard(m) {
      if (m.op === "answer" && typeof m.n === "number") reviewWaiting.get(m.n)?.(m.value);
    }
    async function lookAtPage() {
      const [view, problems] = await Promise.all([askPage("view"), askPage("problems")]);
      if (!isObj(view)) return null;
      return {
        outline: typeof view.outline === "string" ? view.outline : "",
        problems: Array.isArray(problems) ? problems.filter((p) => typeof p === "string").slice(0, 40) : []
      };
    }
    Object.defineProperty(window, "__openArtifactsLook", { value: () => session?.snapshot ? lookAtPage() : Promise.resolve(null) });
    function runAction(id) {
      if (typeof id !== "string") return;
      const action = chrome.snapshot?.actions?.find((a) => a.id === id);
      if (!action || action.disabled) return;
      const now = Date.now();
      if (now - chrome.lastActionAt < 250) return;
      chrome.lastActionAt = now;
      toPageCmd({ cmd: "action", id });
    }
    const WHY_OUT = { needs_chat: "needs_agent" };
    const whyOut = (why) => why ? WHY_OUT[why] ?? why : void 0;
    function snapshotChrome(snap) {
      if (!snap) return {};
      const actions = snap.actions?.map((a) => {
        const why = whyOut(a.why);
        return { id: a.id, ...a.disabled ? { disabled: true } : {}, ...why ? { why } : {} };
      });
      const formats = snap.exports?.map((x) => ({
        format: x.format,
        ...x.disabled ? { disabled: true } : {},
        ...x.interactive ? { interactive: true } : {},
        ...x.variants?.length ? { variants: x.variants.map((v) => ({ id: v.id, ...v.disabled ? { disabled: true } : {} })) } : {}
      }));
      return {
        ...snap.saved ? { saved: snap.saved } : {},
        ...snap.leaveLosesWork ? { leaveLosesWork: true } : {},
        ...actions ? { actions } : {},
        ...formats ? { formats } : {},
        ...snap.shareNotice ? { shareNotice: snap.shareNotice } : {},
        ...typeof snap.hasContent === "boolean" ? { hasContent: snap.hasContent } : {}
      };
    }
    const activity = { asked: false, asks: 0, working: false, known: false, read: 0, timer: null };
    function toOuter(msg) {
      if (!outer || !outerOrigin) return;
      try {
        outer.postMessage(withLegacyEnvelope(msg), outerOrigin);
      } catch {
      }
    }
    function sendReport() {
      const snap = chrome.snapshot;
      const count = session?.comments?.available ? comments.count : snap?.unresolved ?? 0;
      const report = {
        comments: { available: !!session?.comments?.available, on: comments.on, open: comments.listOpen, count, pageButton: comments.pageButton },
        agent: { available: !!session?.agent?.available, listening: false, busy: activity.working },
        history: false,
        share: false,
        shareOn: false,
        // Older Shells list these by label (`exports` / `export`); newer ones use `formats`.
        exports: exportItems().length > 0,
        prints: takesPrintKey(),
        ...snapshotChrome(snap)
      };
      if (shellPrints()) report.formats = [{ format: SHELL_PRINT }, { format: SHELL_MARKDOWN }];
      if (!session?.canExport) {
        report.exports = false;
        report.formats = [];
      }
      toOuter({ openArtifacts: "chrome_report", protocol: CHROME_PROTOCOL, report });
      tellHostKeys();
    }
    function fromOuter(m) {
      if (m.openArtifacts === "agent_target_r" || m.openArtifacts === "agent_target_ev") return views?.fromShell(m);
      if (m.openArtifacts === "chrome_hello") {
        const wasShown = hostShown();
        outerHello = m;
        if (hostShown() !== wasShown) tellVisible();
        views?.fromShell(m);
        const draws = new Set(Array.isArray(m.draws) ? m.draws.filter((d) => typeof d === "string") : []);
        const before = hostDrawsSave();
        chrome.outerDraws = draws;
        resendOverlays();
        sendAsked();
        if (hostDrawsSave() !== before && chrome.snapshot) {
          chrome.sent = Math.min(chrome.sent, 7);
          sendChromeAnswer();
        }
        return sendReport();
      }
      if (m.openArtifacts === "files_changed") return toOuter({ openArtifacts: "files_changed_ok" });
      if (m.openArtifacts === "sample_permission_r") {
        const state = m.state === "granted" || m.state === "prompt" || m.state === "denied" ? m.state : null;
        return permissionAsks.get(String(m.id))?.(state);
      }
      if (m.openArtifacts === "devices_r") return deviceAsks.get(String(m.id))?.(m.states);
      if (m.openArtifacts === "devices_changed") return takeDeviceStates(m.states);
      if (m.openArtifacts === "sample_ev") return shellAnswers.get(String(m.id))?.(m.ev);
      if (m.openArtifacts === "media_ev") return mediaShell?.event(String(m.id), m.ev);
      if (m.openArtifacts === "translate") return toPage({ __ft_cmd: { action: m.action, target: m.target, engineHost: m.engineHost === true } });
      if (m.openArtifacts === "translate_text_r") return toPage({ __ft_xlr: { id: m.id, texts: m.texts, error: m.error } });
      if (m.openArtifacts === "embed_input") return takeEmbedInput(m.input);
      if (m.openArtifacts === "card_takes") {
        cardTakes = m.takes;
        return tellCardTakes();
      }
      if (m.openArtifacts === "embed_event") return overlayEvent(m);
      if (m.openArtifacts !== "chrome_cmd") return;
      const c = m;
      if (c.cmd === "comments_mode") setMode(c.on ?? !comments.on);
      else if (c.cmd === "comments_list") setList(c.open ?? !comments.listOpen);
      else if (c.cmd === "exports") toOuter({ openArtifacts: "chrome_exports", id: c.id, items: exportItems().map((x) => x.item) });
      else if (c.cmd === "export") void runExport(c.label);
      else if (c.cmd === "export_format") void runExportFormat(c);
      else if (c.cmd === "print") printByKey();
      else if (c.cmd === "action") runAction(c.id);
      else if (c.cmd === "goto_anchor") gotoAnchor(c.hash);
    }
    async function pollActivity() {
      const read = ++activity.read;
      if (activity.timer) clearTimeout(activity.timer);
      activity.timer = null;
      const out = await post("activity", {}).catch(() => null);
      if (read !== activity.read) return;
      const working = !!out?.working;
      if (!activity.known || working !== activity.working || activity.asked) {
        activity.asked = false;
        activity.known = true;
        activity.working = working;
        toPage({ __frame_agent_activity: true, working });
        sendReport();
      }
      if (session?.agent?.available) activity.timer = setTimeout(pollActivity, 1e4);
    }
    const RESERVED_FRAGMENT = /^(sidebar|settings|customize|upgrade|downloads)$/;
    const validFragment = (f) => {
      if (typeof f !== "string") return "";
      if (/^\/[^#\\]{0,1023}$/.test(f)) return f;
      return /^[A-Za-z0-9._~-]{1,128}$/.test(f) && !f.startsWith("comment-") && !RESERVED_FRAGMENT.test(f) ? f : "";
    };
    let anchorTimer = null;
    let anchored = false;
    let earlyAnchor = "";
    function onAnchor(fragment) {
      const frag = validFragment(fragment);
      anchored = true;
      const early = earlyAnchor;
      earlyAnchor = "";
      if (early && early !== frag) return toPage({ __frame_anchor_goto: { fragment: early } });
      if (anchorTimer) clearTimeout(anchorTimer);
      anchorTimer = setTimeout(() => {
        const current = location.hash.slice(1);
        if (frag === current || !frag && current && !validFragment(current)) return;
        history.replaceState(history.state, "", `${location.pathname}${location.search}${frag ? `#${frag}` : ""}`);
        toOuter({ openArtifacts: "page_anchor", hash: frag ? `#${frag}` : "" });
      }, 250);
    }
    function gotoAnchor(hash) {
      const frag = validFragment(hash.slice(1));
      if (!frag || frag === location.hash.slice(1)) return;
      history.replaceState(history.state, "", `${location.pathname}${location.search}#${frag}`);
      if (!anchored) earlyAnchor = frag;
      toPage({ __frame_anchor_goto: { fragment: frag } });
    }
    let pressedHere = false;
    for (const type of ["pointerdown", "pointerup", "pointercancel"]) {
      window.addEventListener(type, () => pressedHere = type === "pointerdown", true);
    }
    let keyboardHere = false;
    window.addEventListener("blur", () => keyboardHere = false);
    window.addEventListener("focus", () => {
      keyboardHere = true;
      keyboardToPage();
    });
    function keyboardToPage() {
      setTimeout(() => {
        const active = document.activeElement;
        if (!frame || !keyboardHere || pressedHere || shellCovers() || active && active !== document.body && active !== frame) return;
        focusPage();
      }, 0);
    }
    function focusPage() {
      frame?.blur();
      frame?.focus();
      toPage({ __frame_return_focus: true });
    }
    function onEscape() {
      if (views?.open()) closeCard();
      else if (comments.listOpen) setList(false);
      else if (comments.on) setMode(false);
    }
    const LINK_RETRY_MS = 300;
    const LINK_TRIES = 30;
    const MAX_PLACED = 256;
    const NEAR_PIN = 36 * 0.75;
    const comments = {
      on: false,
      listOpen: false,
      count: 0,
      threads: [],
      /** The threads were listed at least once. */
      listed: false,
      /** The page registered custom anchors (`customAnchors`). */
      custom: false,
      registration: null,
      /** …and wants its pins drawn outside comment mode too (`pinsOutsideMode`). */
      customPins: false,
      /** …and can move a thread to where a pin is dropped (`move`). */
      movable: false,
      /** The page draws its own comments button (`__frame_comments_request {drawn}`). */
      pageButton: false,
      placed: {},
      /** …as the page said, not cleared here while it has not answered yet. */
      answered: false
    };
    const sendTickets = /* @__PURE__ */ new Map();
    let views;
    let outerHello = null;
    function ui() {
      if (views !== void 0) return views;
      const bundle = window.__openArtifactsFrameComments;
      if (!bundle) return null;
      views = bundle.mount(
        $("comments-ui"),
        {
          cap: (method, arg) => cap("comments", method, arg, true),
          sendToAgent: (a) => sendToAgent(a, true),
          refresh: refreshThreads,
          agent: () => ({ available: !!session?.agent?.available, name: agentName(), ...session?.agent?.wakesIdle === false ? { wakesIdle: false } : {} }),
          activeChanged: () => {
            pushThreads();
            coverChanged();
          },
          listChanged: (open) => setList(open),
          modeChanged: (on) => setMode(on),
          composingChanged: (open) => {
            toPage({ __open_artifacts_comments: true, op: "composing", state: open });
            coverChanged();
          },
          draftsChanged: pushDrafts,
          reveal: revealPin,
          move: (id, at) => movePin(id, at),
          toast,
          shellHello: () => outerHello,
          toShell: (message) => toOuter(message),
          commentOnSelection,
          leaveOffer: focusPage
        },
        { launcher: !outer }
      );
      views.setThreads(comments.threads);
      views.setPlaced(comments.placed, comments.answered);
      views.setMode(comments.on);
      views.setPageButton(comments.pageButton);
      views.setMovable(comments.movable);
      return views;
    }
    function needUi() {
      const out = ui();
      if (!out) toast("Comments need the frame client built: node scripts/build.mjs --only frame");
      return out;
    }
    function setCount(n) {
      if (n === comments.count) return;
      comments.count = n;
      sendCommentsState();
      sendReport();
    }
    function sendCommentsState() {
      const available = !!session?.comments?.available;
      toPage({ __frame_comments: true, offered: available, available, showsList: available, on: comments.on, listOpen: comments.listOpen, count: comments.count });
    }
    function reportMode() {
      const color = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
      toPage({ __open_artifacts_comments: true, op: "mode", on: comments.on, color });
    }
    function setMode(on) {
      if (!session?.comments?.available) return;
      on = !!on;
      if (on === comments.on) return;
      comments.on = on;
      if (!on) {
        closeCard();
        if (!comments.customPins) setPlaced({});
      }
      ui()?.setMode(on);
      reportMode();
      pushDrafts();
      sendCommentsState();
      sendReport();
      coverChanged();
    }
    function setList(open) {
      if (comments.listOpen === !!open) return;
      const views2 = open ? needUi() : ui();
      if (open && !views2) return;
      comments.listOpen = !!open;
      views2?.setList(comments.listOpen);
      sendCommentsState();
      sendReport();
      coverChanged();
    }
    function commentsRequest(m) {
      if (typeof m.drawn === "boolean" && m.drawn !== comments.pageButton) {
        comments.pageButton = m.drawn;
        ui()?.setPageButton(m.drawn);
        sendReport();
      }
      if (typeof m.show === "boolean") setList(m.show);
    }
    function setPlaced(map, answered = false) {
      comments.placed = map;
      comments.answered = answered;
      views?.setPlaced(map, answered);
    }
    function onPlaced(raw) {
      if (!comments.on && !comments.customPins) return;
      const out = {};
      if (raw && typeof raw === "object") {
        let n = 0;
        for (const [k, v] of Object.entries(raw)) {
          if (n++ >= MAX_PLACED) break;
          out[k] = v && typeof v === "object" && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x, y: v.y } : null;
        }
      }
      setPlaced(out, true);
      if (Object.keys(out).length) ui();
    }
    let threadRead = 0;
    let receiptTimer;
    async function refreshThreads() {
      const read = ++threadRead;
      clearTimeout(receiptTimer);
      if (!session?.comments?.available) return;
      try {
        const r = await cap("comments", "list", { all: true }, true);
        if (read !== threadRead) return;
        comments.threads = r.threads || [];
        comments.listed = true;
      } catch {
        return;
      }
      if (document.visibilityState !== "hidden" && comments.threads.some((t) => t.agent?.status === "pending" || t.deliveryStatus === "unknown")) {
        receiptTimer = setTimeout(refreshThreads, 1e4);
      }
      setCount(comments.threads.reduce((n, t) => t.resolved ? n : n + (t.messages?.length || 0), 0));
      if (comments.threads.length) ui()?.setThreads(comments.threads);
      else views?.setThreads(comments.threads);
      pushThreads();
    }
    function pushThreads() {
      const active = views?.active() ?? null;
      const threads = comments.threads.map((t) => ({ id: t.id, anchor: t.anchor, resolved: t.resolved, active: t.id === active }));
      toPage({ __open_artifacts_comments: true, op: "threads", registration: comments.registration?.id, threads });
    }
    function visibleDrafts() {
      return comments.registration?.drafts && comments.on && session?.comments.available ? views?.drafts() ?? [] : [];
    }
    function pushDrafts() {
      const registration = comments.registration;
      if (!registration?.drafts) return;
      toPage({ __open_artifacts_comments: true, op: "drafts", registration: registration.id, drafts: visibleDrafts() });
    }
    function reportPosted(receiver, id) {
      if (!receiver?.posted || receiver !== comments.registration || !session?.comments.available || typeof id !== "string") return;
      toPage({ __open_artifacts_comments: true, op: "posted", registration: receiver.id, ids: [id] });
    }
    function revealPin(id) {
      const drafts = visibleDrafts();
      const pins = [...comments.threads.filter((t) => !t.resolved || t.id === id), ...drafts];
      const chosen = pins.find((pin) => pin.id === id);
      if (!chosen) return;
      const at = comments.placed[id];
      const ids = [id];
      if (comments.custom) {
        for (const pin of pins) {
          if (pin.id === id) continue;
          const p = comments.placed[pin.id];
          const same = typeof chosen.anchor === "string" && chosen.anchor !== "" && pin.anchor === chosen.anchor;
          if (same || p && at && Math.hypot(at.x - p.x, at.y - p.y) < NEAR_PIN) ids.push(pin.id);
        }
      }
      pushThreads();
      toPage({
        __open_artifacts_comments: true,
        op: "reveal",
        id,
        registration: comments.registration?.id,
        ...ids.length > 1 ? { group: true, ids, whole: true } : {}
      });
    }
    function commentsUi(method, a) {
      if (method === "custom") {
        if (a.on && !session?.grants.includes("comments")) throw { code: "not_granted", message: "Comments are unavailable." };
        if (!a.on && a.registration !== void 0 && a.registration !== comments.registration?.id) return {};
        comments.registration = a.on ? {
          ...Number.isSafeInteger(a.registration) ? { id: a.registration } : {},
          drafts: a.drafts === true,
          posted: a.posted === true
        } : null;
        comments.custom = !!a.on;
        comments.customPins = !!a.on && !!a.pins;
        comments.movable = !!a.on && !!a.move;
        views?.setMovable(comments.movable);
        askForSelection();
        setPlaced({});
        if (a.on && comments.on) reportMode();
        if (a.on) {
          pushThreads();
          pushDrafts();
        }
        return {};
      }
      if (method === "mode") {
        setMode(!!a.on);
        return {};
      }
      if (method === "placed") {
        onPlaced(a.map);
        return {};
      }
      if (method === "compose") {
        if (comments.custom && a.click && !comments.on) setMode(true);
        const views2 = needUi();
        if (!views2) return { opened: false };
        const typed = views2.draftText();
        if (typed !== null && typed.trim() && !a.area) return { opened: false };
        if (a.click && !a.area && views2.open()) {
          views2.close();
          return { opened: false };
        }
        views2.compose(a.anchor, a.at, typeof a.label === "string" ? a.label : void 0, typeof a.detail === "string" ? a.detail : void 0, placeArg(a.place));
        return { opened: true };
      }
      if (method === "open") {
        if (a.registration !== void 0 && a.registration !== comments.registration?.id) return { opened: false };
        const id = String(a.id ?? "");
        const at = a.at || comments.placed[id];
        const display = needUi();
        if (visibleDrafts().some((draft) => draft.id === id)) return { opened: !!display?.openDraft(id, at) };
        return { opened: !!display?.openThread(id, at) };
      }
      return {};
    }
    let selectionAsked = false;
    function askForSelection() {
      const plain = revealed && session?.key === "page" && session.comments.available && !session.snapshot && !embedded && !cardRead;
      const asks = plain && !comments.custom && !shellCovers();
      if (asks === selectionAsked) return;
      selectionAsked = asks;
      toPage({ __frame_selected_ask: asks });
      if (!asks) views?.offer(null);
    }
    function offerComment(raw) {
      const at = isObj(raw) ? raw : {};
      const all = [at.x, at.y, at.w, at.end];
      const known = selectionAsked && all.every(Number.isInteger) && at.w > 0 && at.end > at.y;
      if (known) ui()?.offer({ x: at.x, y: at.y, w: at.w, end: at.end });
      else views?.offer(null);
    }
    function commentOnSelection() {
      setMode(true);
      toPage({ __open_artifacts_comments: true, op: "words" });
    }
    function closeCard() {
      views?.close();
    }
    window.addEventListener("blur", () => {
      setTimeout(() => {
        if (!comments.on && frame && document.activeElement === frame) views?.outsidePress();
      });
    });
    let moveSeq = 0;
    const moves = /* @__PURE__ */ new Map();
    function movePin(id, at) {
      if (!comments.movable) return;
      const n = ++moveSeq;
      moves.set(n, id);
      setTimeout(() => moves.delete(n), 5e3);
      toPage({ __open_artifacts_comments: true, op: "move", n, id, x: at.x, y: at.y });
    }
    async function onMoved(m) {
      const id = moves.get(m.n);
      moves.delete(m.n);
      if (!id || m.refused || m.anchor === void 0) return;
      try {
        const place = placeArg(m.place);
        await cap("comments", "move", { threadId: id, anchor: m.anchor, ...typeof m.label === "string" ? { label: m.label } : {}, ...typeof m.detail === "string" ? { detail: m.detail } : {}, ...place ? { place } : {} }, true);
      } catch (error) {
        toast(error?.message || "Could not move the comment.");
      }
      void refreshThreads();
    }
    function placeArg(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
      try {
        return JSON.stringify(value).length <= 8192 ? value : void 0;
      } catch {
        return void 0;
      }
    }
    function boundedCommentText(value, maxBytes) {
      if (typeof value !== "string" || value.length > maxBytes || !value.trim()) return void 0;
      return new TextEncoder().encode(value).length <= maxBytes ? value : void 0;
    }
    const agentName = () => session?.agent?.name || "the agent";
    async function sendToAgent(a, own = false) {
      const addsMessage = !a.threadId || typeof a.text === "string" && a.text.trim() || a.annotation;
      const receiver = addsMessage ? comments.registration : null;
      if (await cap("comments", "canSendToAgent", {}, own) !== "available") {
        throw { code: "forbidden", message: "Sending to the agent is unavailable. You can still post a comment." };
      }
      const ticket = randomId(10);
      const asked2 = new Promise((resolve) => {
        let timer = setTimeout(() => {
          if (sendTickets.delete(ticket)) resolve({ handled: false });
        }, 1500);
        sendTickets.set(ticket, (m) => {
          if (m?.pending === true) {
            clearTimeout(timer);
            timer = setTimeout(() => {
              if (sendTickets.delete(ticket)) resolve({ handled: false });
            }, 12e4);
            return;
          }
          clearTimeout(timer);
          resolve(m);
        });
      });
      toPage({ __open_artifacts_comments: true, op: "send", ticket, payload: a });
      const r = await asked2;
      const reply = boundedCommentText(r?.reply, 500);
      if (r?.handled === true) return { status: "handled", ...reply && { reply } };
      const operation = typeof a.operation === "string" ? a.operation : randomId(24);
      let out;
      try {
        out = await cap("comments", "sendToAgent", { ...a, operation }, own);
      } catch (error) {
        if (!own || error?.code === "forbidden") throw error;
        const saved = await cap("comments", "submission", { operation }, true).catch(() => null);
        if (!saved) throw error;
        out = saved;
      }
      reportPosted(receiver, out?.threadId);
      void refreshThreads();
      return reply ? { ...out, reply } : out;
    }
    let askedThreadDone = false;
    function openAskedThread() {
      const id = params.get("comment");
      if (!id || askedThreadDone) return;
      askedThreadDone = true;
      const url = new URL(location.href);
      url.searchParams.delete("comment");
      history.replaceState(history.state, "", url.href);
      const start = (waits) => {
        if (!comments.listed) {
          if (waits > 0) setTimeout(() => start(waits - 1), LINK_RETRY_MS);
          return;
        }
        const t = comments.threads.find((x) => x.id === id || x.id.startsWith(id));
        if (!t) return;
        let shown = false;
        const attempt = (n) => {
          const cards = needUi();
          if (shown && comments.answered && cards?.active() !== t.id) return;
          cards?.show(t.id);
          shown ||= cards?.active() === t.id;
          if (comments.placed[t.id] || n <= 1) return;
          setTimeout(() => attempt(n - 1), LINK_RETRY_MS);
        };
        attempt(LINK_TRIES);
      };
      start(LINK_TRIES);
    }
    function showProblem(title, text) {
      $("problemTitle").textContent = title;
      $("problemText").textContent = text;
      $("problemAgent").hidden = !session?.agent?.available;
      $("problemNote").textContent = "";
      $("problem").hidden = false;
      shows("problem");
      coverChanged();
    }
    const hideProblem = () => {
      $("problem").hidden = true;
      if (document.documentElement.dataset.openArtifactsShell === "problem") shows(null);
      coverChanged();
    };
    let toastTimer = null;
    function toast(text) {
      if (session?.snapshot) return;
      const t = $("toast");
      t.textContent = text;
      t.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.hidden = true, 3500);
    }
    $("problemReload").onclick = () => {
      hideProblem();
      reloadPage(ver);
    };
    $("problemAgent").onclick = async () => {
      const b = $("problemAgent");
      b.disabled = true;
      const out = await post("agent", { text: `The ${session?.key} page of this artifact did not start within ${session?.readyTimeoutS} seconds. Please look at why.` }).catch((e) => ({ error: e }));
      b.disabled = false;
      $("problemNote").textContent = out?.error ? `Could not reach the agent: ${out.error.message || out.error}` : "The agent has been asked.";
    };
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") onEscape();
      else if (session?.comments?.available && !document.fullscreenElement && isCommentShortcut(ev)) {
        ev.preventDefault();
        if (!ev.repeat) toggleCommentsByKey(false);
      } else if (isPrintShortcut(ev) && takesPrintKey()) {
        ev.preventDefault();
        if (!ev.repeat) printByKey();
      }
    });
    document.addEventListener("fullscreenchange", sendReport);
    document.addEventListener("visibilitychange", tellVisible);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => toPage({ __frame_theme: { theme: theme() } }));
    window.addEventListener("resize", () => {
      toPage(viewportMessage());
      replaceOverlays();
    });
    window.addEventListener("pageshow", () => {
      chrome.sent = Math.min(chrome.sent, 7);
      if (chrome.snapshot) sendChromeAnswer();
    });
    window.addEventListener("popstate", () => {
      const frag = validFragment(location.hash.slice(1));
      if (frag) toPage({ __frame_anchor_goto: { fragment: frag } });
    });
    void (async () => {
      try {
        const r = await fetch(api("session"), { credentials: "same-origin" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        session = await r.json();
      } catch (error) {
        showProblem("This artifact cannot open", `The type server did not answer (${error?.message || error}).`);
        return;
      }
      if (outerPending && session.outerOrigins?.includes(askedOuter)) {
        outerOrigin = askedOuter;
        outer = window.parent;
      }
      embedded = embedAsked && !!outer;
      const early = outer ? outerEarly.splice(0) : [];
      outerEarly.length = 0;
      contentOrigin = session.contentOrigin;
      ver = session.ver;
      gen = session.brokerGen;
      document.title = session.title || "Artifact";
      comments.count = session.comments?.count || 0;
      await syncDevices();
      openStream();
      mountPage();
      if (!outer && session.comments?.available) ui();
      sendReport();
      for (const m of early) fromOuter(m);
    })();
  })();
})();
