"use strict";
(() => {
  // packages/server-sdk/src/frame/client/page.ts
  (() => {
    "use strict";
    const w = window;
    if (w.__openArtifactsPage) return;
    w.__openArtifactsPage = true;
    const boot = w.__OPEN_ARTIFACTS_FRAME || {};
    const SHELL = boot.shellOrigin || "";
    const parentWin = window.parent;
    const framed = !!SHELL && !!parentWin && parentWin !== window;
    const nested = (() => {
      try {
        return window.frameElement !== null;
      } catch {
        return true;
      }
    })();
    const isRecord = (value) => value !== null && typeof value === "object";
    function post(msg) {
      if (!framed || nested) return;
      try {
        parentWin.postMessage(msg, SHELL);
      } catch {
      }
    }
    const fromShell = /* @__PURE__ */ new Map();
    window.addEventListener("message", (ev) => {
      if (ev.source !== parentWin || ev.origin !== SHELL || !isRecord(ev.data)) return;
      for (const [key, handle] of fromShell) {
        if (key in ev.data) {
          try {
            handle(ev.data);
          } catch {
          }
          return;
        }
      }
    });
    const session = (() => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    })();
    function readStored(key) {
      try {
        const raw = session?.getItem(key);
        return raw == null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    }
    function store(key, value) {
      try {
        session?.setItem(key, JSON.stringify(value));
      } catch {
      }
    }
    function unstore(key) {
      try {
        session?.removeItem(key);
      } catch {
      }
    }
    const nextFrame = typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(() => fn()) : (fn) => setTimeout(fn, 16);
    const loaded = document.readyState === "complete" ? Promise.resolve() : new Promise((done) => addEventListener("load", () => done(), { once: true }));
    const parsed = document.readyState !== "loading" ? Promise.resolve() : new Promise((done) => document.addEventListener("DOMContentLoaded", () => done(), { once: true }));
    const pagePath = (() => {
      const m = /^\/_f\/[^/]{1,128}\/(.*)$/.exec(location.pathname);
      return (m ? m[1] : location.pathname).replace(/(^|\/)index\.html$/, "$1");
    })();
    const named = (() => {
      try {
        const value = JSON.parse(window.name);
        return isRecord(value) ? value : {};
      } catch {
        return {};
      }
    })();
    const tab = typeof named.tab === "string" && /^[0-9a-z]{1,32}$/.test(named.tab) ? named.tab : null;
    const hasFragment = () => {
      try {
        const hash2 = location.hash;
        return hash2.length > 1 && (hash2.startsWith("#comment-") || !fragmentIsState(hash2.slice(1)));
      } catch {
        return true;
      }
    };
    function fragmentIsState(fragment) {
      const metas = document.querySelectorAll('meta[name="open-artifacts:fragment" i]');
      if (metas[metas.length - 1]?.getAttribute("content")?.trim().toLowerCase() !== "no-jump") return false;
      return fragmentIds(fragment).every((id) => document.getElementById(id) === null && document.getElementsByName(id).length === 0);
    }
    function fragmentIds(fragment) {
      try {
        const decoded = decodeURIComponent(fragment);
        return decoded === fragment ? [fragment] : [fragment, decoded];
      } catch {
        return [fragment];
      }
    }
    function fragmentTarget() {
      if (!hasFragment() || location.hash.length > 129) return null;
      for (const id of fragmentIds(location.hash.slice(1))) {
        const el = document.getElementById(id);
        if (el) return el;
      }
      return null;
    }
    function scrollWindowTo(top) {
      try {
        window.scrollTo({ top, left: 0, behavior: "instant" });
      } catch {
        window.scrollTo(0, top);
      }
    }
    function scrollBoxTo(box, top, left) {
      try {
        box.scrollTo({ top, left, behavior: "instant" });
      } catch {
        box.scrollTop = top;
        box.scrollLeft = left;
      }
    }
    function pathTo(el) {
      const steps = [];
      for (let at = el, depth = 0; at && at !== document.documentElement && depth < 32; at = at.parentElement, depth++) {
        if (at.id && at.id.length <= 128) {
          steps.unshift(`#${CSS.escape(at.id)}`);
          return steps.join(" > ");
        }
        const parent = at.parentElement;
        if (!parent) break;
        steps.unshift(`${at.localName}:nth-child(${Array.prototype.indexOf.call(parent.children, at) + 1})`);
      }
      return steps.length ? `:root > ${steps.join(" > ")}` : null;
    }
    function find(selector) {
      if (typeof selector !== "string" || !selector || selector.length > 2048) return null;
      try {
        return document.querySelector(selector);
      } catch {
        return null;
      }
    }
    const SCROLL_KEY = tab ? `open-artifacts:scroll:${tab}` : "open-artifacts:scroll";
    const LAST_KEY = named.keep === true && boot.id ? `open-artifacts:last-scroll:${boot.id}` : null;
    const SCROLL_SAVE_MS = 150;
    function readLast() {
      if (!LAST_KEY) return null;
      try {
        const raw = window.localStorage.getItem(LAST_KEY);
        return raw == null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    }
    function storeLast(value) {
      if (!LAST_KEY) return;
      try {
        window.localStorage.setItem(LAST_KEY, JSON.stringify(value));
      } catch {
      }
    }
    const isRoot = (el) => el === document.body || el === document.documentElement;
    function pinned(el) {
      for (let at = el; at && !isRoot(at); at = at.parentElement) {
        const { position } = getComputedStyle(at);
        if (position === "fixed" || position === "sticky") return true;
      }
      return false;
    }
    function topAnchors() {
      const out = [];
      if (!innerWidth || !innerHeight) return out;
      for (const x of [innerWidth / 2, innerWidth / 4, innerWidth * 3 / 4]) {
        for (const y of [1, 80, 160]) {
          const el = document.elementsFromPoint(x, y).find((found) => !pinned(found));
          if (!el || isRoot(el) || el.getBoundingClientRect().height > innerHeight * 2) continue;
          const path = pathTo(el);
          if (path && !out.some(([p]) => p === path)) out.push([path, Math.round(-el.getBoundingClientRect().top)]);
          break;
        }
      }
      return out;
    }
    function keptScroll(value) {
      if (!isRecord(value) || typeof value.y !== "number" || !Number.isFinite(value.y) || value.y < 0 || typeof value.p !== "string") return null;
      const anchors = Array.isArray(value.a) ? value.a.filter((a) => Array.isArray(a) && typeof a[0] === "string" && typeof a[1] === "number" && Number.isFinite(a[1])).slice(0, 3) : void 0;
      return { p: value.p, y: value.y, ...anchors?.length ? { a: anchors } : {} };
    }
    function keptTop(kept) {
      for (const [path, into] of kept.a ?? []) {
        const el = find(path);
        if (el) return Math.max(0, Math.round(el.getBoundingClientRect().top + scrollY + into));
      }
      return kept.y;
    }
    if (!nested) {
      let saveTimer;
      let ownScroll = false;
      let personScrolled = false;
      const save = () => {
        clearTimeout(saveTimer);
        saveTimer = void 0;
        const y = Math.round(scrollY);
        const kept = { p: pagePath, y, ...y > 0 ? { a: topAnchors() } : {} };
        store(SCROLL_KEY, kept);
        storeLast(kept);
      };
      addEventListener(
        "scroll",
        () => {
          if (ownScroll) {
            ownScroll = false;
            return;
          }
          personScrolled = true;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(save, SCROLL_SAVE_MS);
        },
        { passive: true }
      );
      addEventListener("pagehide", () => {
        if (saveTimer !== void 0) save();
      });
      const restore = (kept) => {
        if (!innerHeight) return;
        const top = keptTop(kept);
        if (Math.round(scrollY) === top) return;
        ownScroll = true;
        scrollWindowTo(top);
      };
      void parsed.then(() => {
        const here = keptScroll(readStored(SCROLL_KEY));
        const kept = here ?? keptScroll(readLast());
        if (!kept || kept.p !== pagePath) {
          store(SCROLL_KEY, { p: pagePath, y: 0 });
          return;
        }
        if (hasFragment()) return;
        if (!here) store(SCROLL_KEY, kept);
        restore(kept);
        const again = () => {
          if (!personScrolled) restore(kept);
        };
        if (!innerHeight) addEventListener("resize", again, { once: true });
        if (!innerHeight || Math.round(scrollY) !== keptTop(kept)) void loaded.then(() => nextFrame(again));
      });
      if (!innerHeight) {
        addEventListener(
          "resize",
          () => {
            if (document.readyState === "complete") document.querySelector(":target")?.scrollIntoView({ behavior: "instant" });
          },
          { once: true }
        );
      }
    }
    const RELOAD_KEY = "open-artifacts:reload";
    const INPUT_KEY = "open-artifacts:reload-input";
    const RELOAD_FRESH_MS = 1e4;
    const MAX_BOXES = 32;
    const MAX_UP = 64;
    const MAX_INPUTS = 256;
    const MAX_FIELD = 8192;
    const RESTORE_FRAMES = 30;
    const INPUT_TYPES = ["pointerdown", "pointerup", "click", "keydown", "keyup"];
    const MADE_UP_ID = /(?:^|\W)(?::[rR][0-9a-zH]+:|«[rR][0-9a-zH]+»|_[rR]_[0-9a-zH]+_)(?:\W|$)/;
    const TEXT_TYPES = /^(?:text|search|url|tel|)$/;
    const isField = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
    const isTextField = (el) => el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement && TEXT_TYPES.test(el.type);
    const edited = /* @__PURE__ */ new WeakSet();
    const draftBase = (el) => hash(JSON.stringify([el.type, el.name, el.defaultValue]));
    let backgroundDraft = null;
    const SECRET_WORD = /^(?:pass(?:word|wd|code|phrase)?|pwd|secret|token|apikey|cv[vc]|ssn|iban|pin|(?:card|cc|account|acct|routing)(?:number|num|no))\d*$/;
    const SECRET_PAIR = /^(?:api key|(?:card|cc|account|acct|routing) (?:number|num|no))\d*$/;
    const SECRET_AUTOCOMPLETE = /\b(?:off|new-password|current-password|one-time-code|cc-[a-z-]+)\b/i;
    function isSecret(el) {
      if (!isField(el)) return false;
      if (el.__artifactSecret === true) return true;
      if (el instanceof HTMLInputElement && el.type === "password") return true;
      for (const selector of [":autofill", ":-webkit-autofill"]) {
        try {
          if (el.matches(selector)) return true;
        } catch {
        }
      }
      const named2 = [el.name, el.id].some((text) => {
        const words = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
        return words.some((word, i) => SECRET_WORD.test(word) || SECRET_PAIR.test(`${word} ${words[i + 1] ?? ""}`));
      });
      return named2 || SECRET_AUTOCOMPLETE.test(el.getAttribute("autocomplete") ?? "") || SECRET_AUTOCOMPLETE.test(el.form?.getAttribute("autocomplete") ?? "");
    }
    const ROLE_OF_TAG = {
      a: "link",
      area: "link",
      aside: "complementary",
      dialog: "dialog",
      fieldset: "group",
      form: "form",
      li: "listitem",
      main: "main",
      nav: "navigation",
      section: "region",
      table: "table",
      td: "cell",
      th: "columnheader",
      tr: "row"
    };
    const GROUP_ROLES = /^(?:toolbar|group|radiogroup|region|listbox|tree|treegrid|grid|table|tablist|tabpanel|menu|menubar|dialog|alertdialog|navigation|complementary|form|search|main)$/;
    const ITEM_ROLES = /^(?:row|option|treeitem|gridcell|cell|tab|listitem|menuitem)$/;
    const CONTENT_NAMED = /^(?:button|link|summary|checkbox|radio|switch|columnheader|rowheader|menuitemcheckbox|menuitemradio|row|option|treeitem|gridcell|cell|tab|listitem|menuitem)$/;
    function roleOf(el) {
      const given = el.getAttribute("role")?.trim().split(/\s+/, 1)[0]?.toLowerCase();
      return (given || (el instanceof HTMLInputElement ? `input:${el.type}` : ROLE_OF_TAG[el.localName]) || el.localName).slice(0, 32);
    }
    const squeeze = (text) => (text ?? "").slice(0, 1e3).trim().replace(/\s+/g, " ");
    function textOf(el) {
      if (!el) return "";
      let text = "";
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = 0; n < 256 && text.length < 80 && walk.nextNode(); n++) {
        if (!walk.currentNode.parentElement?.closest("textarea,select,script,style")) text = squeeze(`${text} ${walk.currentNode.nodeValue ?? ""}`);
      }
      return text.slice(0, 80);
    }
    function nameOf(el, fromContent) {
      const labelledBy = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/, 8).map((id) => id ? textOf(document.getElementById(id)) : "").join(" ");
      return squeeze(el.getAttribute("aria-label")) || squeeze(labelledBy) || textOf(isField(el) ? el.labels?.[0] : null) || textOf(el.localName === "fieldset" ? el.querySelector(":scope > legend") : null) || (fromContent ? textOf(el) : "") || squeeze(el.getAttribute("title")) || squeeze(el.getAttribute("placeholder"));
    }
    function hash(text) {
      let h = 2166136261;
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      return h >>> 0;
    }
    function markOf(el) {
      const role = roleOf(el);
      const within = [];
      let up = el.parentElement;
      for (let steps = 0; up && steps < MAX_UP && within.length < 8; up = up.parentElement, steps++) {
        const upRole = roleOf(up);
        const item = ITEM_ROLES.test(upRole);
        const label = item || GROUP_ROLES.test(upRole) ? nameOf(up, item) : "";
        if (label) within.push(hash(`${upRole} ${label}`));
      }
      return { role, name: hash(nameOf(el, CONTENT_NAMED.test(role))), within };
    }
    const sameMark = (a, b) => a.role === b.role && a.name === b.name && a.within.join() === b.within.join();
    function focusTargetOf(state) {
      const focus = state.focus;
      const el = focus ? document.getElementById(focus.id) : null;
      if (!(el instanceof HTMLElement || el instanceof SVGElement) || isSecret(el)) return null;
      if (!MADE_UP_ID.test(focus.id) || !focus.control) return el;
      try {
        return sameMark(focus.control, markOf(el)) ? el : null;
      } catch {
        return null;
      }
    }
    const scrolls = (el, top, left) => {
      const style = getComputedStyle(el);
      const can = /auto|scroll|overlay/;
      return (top === 0 || can.test(style.overflowY)) && (left === 0 || can.test(style.overflowX));
    };
    const isWindowScroller = (el) => el === document.body || el === document.documentElement || el === document.scrollingElement;
    function captureReload(gen, seq) {
      const state = { gen, at: Date.now(), path: pagePath, seq };
      const offset = (el) => [Math.round(el.scrollTop), Math.round(el.scrollLeft)];
      const scrolled = [...document.querySelectorAll("[id]")].filter((el) => el.id.length <= 128 && offset(el).some(Boolean) && !isWindowScroller(el));
      if (scrolled.length) state.boxes = scrolled.slice(0, MAX_BOXES).map((el) => [el.id, ...offset(el)]);
      const target = fragmentTarget();
      const above = [];
      let up = target?.parentElement ?? null;
      for (let steps = 1; up && steps <= MAX_UP && above.length < MAX_BOXES; up = up.parentElement, steps++) {
        const top = Math.round(up.scrollTop);
        const left = Math.round(up.scrollLeft);
        if ((top || left) && (!up.id || up === document.body) && !isWindowScroller(up) && scrolls(up, top, left)) above.push([steps, up.localName, top, left]);
      }
      if (above.length) state.above = above;
      const focused = document.hasFocus();
      const active = !focused && document.activeElement === document.body && backgroundDraft?.isConnected ? backgroundDraft : document.activeElement;
      if (active instanceof HTMLElement && active.id && active !== document.body && (focused || edited.has(active)) && !isSecret(active)) {
        const focus = { id: active.id };
        if (!focused) focus.inactive = true;
        if (MADE_UP_ID.test(active.id)) {
          try {
            focus.control = markOf(active);
          } catch {
          }
        }
        if (isTextField(active) && active.value.length <= MAX_FIELD) {
          focus.value = active.value;
          if (edited.has(active)) focus.draftBase = draftBase(active);
        }
        try {
          const field = active;
          if (typeof field.selectionStart === "number" && typeof field.selectionEnd === "number") focus.sel = [field.selectionStart, field.selectionEnd];
        } catch {
        }
        state.focus = focus;
      }
      return state;
    }
    function takeReload() {
      const value = readStored(RELOAD_KEY);
      unstore(RELOAD_KEY);
      if (!isRecord(value) || value.path !== pagePath || typeof value.at !== "number" || Date.now() - value.at > RELOAD_FRESH_MS) {
        unstore(INPUT_KEY);
        return null;
      }
      return value;
    }
    function takeInputs() {
      const value = readStored(INPUT_KEY);
      unstore(INPUT_KEY);
      return Array.isArray(value) ? value.filter((e) => isRecord(e) && typeof e.seq === "number" && typeof e.type === "string" && INPUT_TYPES.includes(e.type)).slice(0, MAX_INPUTS) : [];
    }
    function restoreBoxes(state, done, force) {
      let all = true;
      const wanted = (state.boxes ?? []).map(([id, top, left]) => [document.getElementById(id), top, left]);
      const target = fragmentTarget();
      for (const [steps, tag, top, left] of state.above ?? []) {
        let up = target;
        for (let i = 0; up && i < Math.min(steps, MAX_UP); i++) up = up.parentElement;
        if (up && up.localName === tag && (!up.id || up === document.body) && !isWindowScroller(up) && scrolls(up, top, left)) wanted.push([up, top, left]);
      }
      for (const [el, top, left] of wanted) {
        if (!el) {
          all = false;
          continue;
        }
        if (done.has(el)) continue;
        if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
          done.add(el);
          continue;
        }
        const fits = el.scrollHeight - el.clientHeight >= Math.abs(top) - 1 && el.scrollWidth - el.clientWidth >= Math.abs(left) - 1;
        if (fits || force) {
          scrollBoxTo(el, top, left);
          if (fits || el.scrollTop !== 0 || el.scrollLeft !== 0) done.add(el);
        }
        all &&= fits;
      }
      return all;
    }
    function focusAgain(el) {
      if (!document.hasFocus()) heldFocus = el;
      else if (document.activeElement !== el) el.focus({ preventScroll: true });
    }
    function restoreFocus(state) {
      const active = document.activeElement;
      const el = focusTargetOf(state);
      if (!el || !state.focus || active && active !== document.body && active !== el) return;
      const { value, draftBase: base, sel, inactive } = state.focus;
      if (!inactive && !heldFocus) focusAgain(el);
      if (!isTextField(el) || isSecret(el)) return;
      if (typeof value === "string" && base !== void 0 && !el.readOnly && !el.disabled && asMarkupHasIt(el) && draftBase(el) === base) {
        el.value = value;
        edited.add(el);
        if (!document.hasFocus()) backgroundDraft = el;
      }
      if (sel && (value === void 0 || el.value === value)) {
        try {
          el.setSelectionRange(sel[0], sel[1]);
        } catch {
        }
      }
    }
    const CLICKABLE = "a[href],area[href],button,input[type=submit],input[type=reset],input[type=image],input[type=file]";
    const replayableClick = (el) => el.closest(CLICKABLE) === null && el.closest("a")?.hasAttributeNS("http://www.w3.org/1999/xlink", "href") !== true && (isField(el) || el.closest("label") === null);
    function fieldsThePageSet(state) {
      const set = /* @__PURE__ */ new Set();
      for (const field of document.querySelectorAll("input[id],textarea[id],select[id]")) {
        if (field.id === state.focus?.id && state.focus.value !== void 0 && isTextField(field)) {
          if (field.value !== state.focus.value) set.add(field.id);
        } else if (!(field instanceof HTMLInputElement && field.type === "radio") && !asMarkupHasIt(field)) set.add(field.id);
      }
      return set;
    }
    function asMarkupHasIt(field) {
      if (field instanceof HTMLSelectElement) {
        const options = [...field.options];
        let i = options.length - 1;
        while (i >= 0 && !options[i].hasAttribute("selected")) i--;
        return field.selectedIndex === (i >= 0 ? i : options.length && !field.multiple ? 0 : -1);
      }
      if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) return field.checked === field.defaultChecked;
      if (field instanceof HTMLInputElement && (field.type === "range" || field.type === "color")) {
        const twin = field.cloneNode(false);
        twin.value = twin.defaultValue;
        return twin.value === field.value;
      }
      return field.value === field.defaultValue;
    }
    const replayed = /* @__PURE__ */ new WeakSet();
    function replay(input, pageSet, stopped) {
      const target = input.id ? document.getElementById(input.id) : null;
      const at = target ?? (typeof input.x === "number" && typeof input.y === "number" ? document.elementFromPoint(input.x, input.y) : null) ?? document.activeElement ?? document.body;
      if (!at) return;
      const toggle = input.type === "click" && typeof input.checked === "boolean" && target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio");
      if (toggle ? target.checked === input.checked : target !== null && pageSet.has(target.id)) return;
      if (input.type === "click" && (!target || !replayableClick(target))) return;
      if ((input.type === "keydown" || input.type === "keyup") && input.key === "Escape") return;
      const base = { bubbles: true, cancelable: true, composed: true };
      const key = input.type === "keydown" || input.type === "keyup";
      const event = key ? new KeyboardEvent(input.type, { ...base, key: input.key, code: input.code, shiftKey: input.shift === true }) : input.type !== "click" && typeof PointerEvent === "function" ? new PointerEvent(input.type, { ...base, clientX: input.x, clientY: input.y, button: input.button ?? 0 }) : new MouseEvent(input.type, { ...base, clientX: input.x, clientY: input.y, button: input.button ?? 0 });
      replayed.add(event);
      at.dispatchEvent(event);
      if (input.type === "pointerdown" && isTextField(target) && target.value !== "") stopped.add(target);
      if (input.type !== "keydown" || typeof input.key !== "string") return;
      if (!isTextField(target) || target.readOnly || target.disabled || isSecret(target)) return;
      const typed = input.key.length === 1;
      if (!typed && !/^(?:Backspace|Delete|Shift|CapsLock)$/.test(input.key)) {
        stopped.add(target);
        return;
      }
      if (event.defaultPrevented || stopped.has(target) || !(typed || input.key === "Backspace" || input.key === "Delete")) return;
      focusAgain(target);
      let from = target.selectionStart ?? target.value.length;
      let to = target.selectionEnd ?? target.value.length;
      if (!typed && from === to) {
        if (input.key === "Backspace") from = Math.max(0, from - 1);
        else to = Math.min(target.value.length, to + 1);
      }
      target.setRangeText(typed ? input.key : "", from, to, "end");
      const inputEvent = new InputEvent("input", {
        bubbles: true,
        data: typed ? input.key : null,
        inputType: typed ? "insertText" : input.key === "Backspace" ? "deleteContentBackward" : "deleteContentForward"
      });
      replayed.add(inputEvent);
      target.dispatchEvent(inputEvent);
    }
    const mac = (() => {
      try {
        return /^(?:Mac|iP)/.test(navigator.platform);
      } catch {
        return false;
      }
    })();
    let inputSeq = 0;
    let recording = false;
    const recorded = [];
    function standIn(k, key) {
      const typedWithOption = mac && k.altKey && !k.ctrlKey && !k.metaKey;
      const symbol = key.length === 1 && /[^\sA-Za-z0-9]/.test(key);
      if (symbol && (typedWithOption || k.getModifierState?.("AltGraph") === true)) return null;
      if (k.isComposing || key === "Process" || key === "Dead") return "Process";
      for (const [held, name] of [
        [k.metaKey, "Meta"],
        [k.ctrlKey, "Control"],
        [k.altKey, "AltGraph"]
      ]) {
        if (held) return name;
      }
      return null;
    }
    function record(ev) {
      if (replayed.has(ev) || recorded.length >= MAX_INPUTS) return;
      const k = ev;
      const p = ev;
      let key = typeof k.key === "string" ? k.key : void 0;
      let code = typeof k.code === "string" ? k.code : void 0;
      if (key !== void 0 && isSecret(ev.composedPath?.()[0] ?? ev.target)) return;
      const id = ev.target instanceof Element && ev.target.id ? ev.target.id : void 0;
      const stand = key === void 0 ? null : standIn(k, key);
      if (stand !== null) {
        const last = recorded.at(-1);
        if (ev.type !== "keydown" || last && last.code === "" && last.key === stand && last.id === id) return;
        key = stand;
        code = "";
      }
      const toggle = ev.type === "click" && ev.target instanceof HTMLInputElement && /^(checkbox|radio)$/.test(ev.target.type) ? ev.target : null;
      const pressed = !ev.type.startsWith("key") && typeof p.clientX === "number";
      recorded.push({
        seq: ++inputSeq,
        type: ev.type,
        ...id === void 0 ? {} : { id },
        ...pressed ? { x: Math.round(p.clientX), y: Math.round(p.clientY), button: p.button } : {},
        ...key === void 0 ? {} : { key, code, ...k.shiftKey && code !== "" ? { shift: true } : {} },
        ...toggle ? { checked: toggle.checked } : {}
      });
      store(INPUT_KEY, recorded);
    }
    function startRecording() {
      if (recording) return;
      recording = true;
      recorded.length = 0;
      unstore(INPUT_KEY);
      for (const type of INPUT_TYPES) addEventListener(type, record, { capture: true, passive: true });
      addEventListener(
        "pagehide",
        () => {
          for (const type of INPUT_TYPES) removeEventListener(type, record, true);
        },
        { once: true }
      );
    }
    fromShell.set("__frame_hot_capture", (m) => {
      const gen = typeof m.gen === "number" ? m.gen : 0;
      if (!nested) {
        try {
          store(RELOAD_KEY, captureReload(gen, inputSeq));
        } catch {
          unstore(RELOAD_KEY);
        }
        startRecording();
      }
      post({ __frame_hot_state: true, gen });
    });
    if (!nested) {
      addEventListener("input", (ev) => {
        if ((ev.isTrusted || replayed.has(ev)) && isTextField(ev.target)) edited.add(ev.target);
      }, true);
      const state = takeReload();
      if (state) {
        let personActed = false;
        for (const type of ["keydown", "pointerdown"]) addEventListener(type, (ev) => {
          if (ev.isTrusted) {
            personActed = true;
            backgroundDraft = null;
          }
        }, { capture: true, passive: true });
        const done = /* @__PURE__ */ new WeakSet();
        void parsed.then(() => {
          let frames = 0;
          const step = () => {
            if (personActed) return;
            if (restoreBoxes(state, done, false)) return;
            if (++frames < RESTORE_FRAMES) nextFrame(step);
            else void loaded.then(() => nextFrame(() => !personActed && restoreBoxes(state, done, true)));
          };
          step();
        });
        void loaded.then(() => {
          const restore = () => {
            if (personActed) {
              unstore(INPUT_KEY);
              return;
            }
            restoreFocus(state);
            const later = takeInputs().filter((input) => input.seq > state.seq);
            if (!later.length) return;
            const pageSet = fieldsThePageSet(state);
            const stopped = /* @__PURE__ */ new Set();
            for (const input of later) {
              try {
                replay(input, pageSet, stopped);
              } catch {
              }
            }
          };
          if (document.hidden) restore();
          else nextFrame(restore);
        });
      }
    }
    const ANCHOR = /^[A-Za-z0-9._~-]{1,128}$/;
    if (!nested && pagePath === "") {
      const anchorNow = () => {
        const fragment = location.hash.slice(1);
        return ANCHOR.test(fragment) ? fragment : "";
      };
      let reported;
      const reportAnchor = () => {
        const fragment = anchorNow();
        const element = fragment !== "" && document.getElementById(fragment) !== null;
        const said = `${fragment} ${element}`;
        if (said === reported) return;
        reported = said;
        post({ __frame_anchor: true, fragment, ...element ? { element: true } : {} });
      };
      addEventListener("hashchange", reportAnchor);
      addEventListener("popstate", reportAnchor);
      void parsed.then(reportAnchor);
      for (const method of ["pushState", "replaceState"]) {
        try {
          const original = History.prototype[method];
          history[method] = function(...args) {
            try {
              original.apply(this, args);
            } finally {
              reportAnchor();
            }
          };
        } catch {
        }
      }
      fromShell.set("__frame_anchor_goto", (m) => {
        const goto = isRecord(m.__frame_anchor_goto) ? m.__frame_anchor_goto : null;
        const fragment = typeof goto?.fragment === "string" && ANCHOR.test(goto.fragment) ? goto.fragment : null;
        reported = void 0;
        if (fragment !== null && fragment !== anchorNow()) {
          try {
            location.replace(new URL(`#${fragment}`, location.href).href);
          } catch {
          }
        }
        reportAnchor();
      });
    }
    const VERSIONED = /^\/_f\/[^/]{1,128}\//;
    const pageRoot = () => {
      const m = VERSIONED.exec(location.pathname);
      return m ? new URL(m[0], location.origin) : null;
    };
    const isChromium = (() => {
      try {
        const brands = navigator.userAgentData?.brands;
        return Array.isArray(brands) && brands.some((b) => b?.brand === "Chromium");
      } catch {
        return false;
      }
    })();
    function linkOf(ev) {
      for (const at of ev.composedPath ? ev.composedPath() : [ev.target]) {
        if (at instanceof Element && hrefOf(at) !== null) return at;
      }
      return null;
    }
    function hrefOf(el) {
      if (el.localName !== "a" && el.localName !== "area") return null;
      const href = el.getAttribute("href");
      if (href === null && el.namespaceURI === "http://www.w3.org/2000/svg") return el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      return href;
    }
    const targetOf = (el) => (el.getAttribute("target") ?? document.querySelector("base[target]")?.getAttribute("target") ?? "").toLowerCase();
    const asksNewTab = (ev) => ev.type === "auxclick" || ev.metaKey || ev.ctrlKey || ev.shiftKey;
    const opensElsewhere = (ev, el) => asksNewTab(ev) || ev.altKey || !["", "_self", "_top", "_parent"].includes(targetOf(el));
    const plainClick = (ev, el) => ev.button === 0 && !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) && !(el instanceof HTMLElement && el.isContentEditable);
    function hasFrameNamed(name, win = window) {
      try {
        for (let i = 0; i < win.length; i++) {
          const child = win[i];
          if (child && (child.name.toLowerCase() === name || hasFrameNamed(name, child))) return true;
        }
        return false;
      } catch {
        return true;
      }
    }
    function opensNewTab(ev, el) {
      const target = targetOf(el);
      if (!plainClick(ev, el) || el.hasAttribute("download")) return false;
      return target === "_blank" || !["", "_self"].includes(target) && (["_top", "_parent"].includes(target) || !hasFrameNamed(target));
    }
    const prevented = (ev) => Reflect.get(Event.prototype, "defaultPrevented", ev) === true;
    function urlOf(href, base = document.baseURI) {
      try {
        return new URL(href, base);
      } catch {
        return null;
      }
    }
    let lastBlocked = 0;
    function blocked(kind) {
      const now = Date.now();
      if (now - lastBlocked < 1e3) return;
      lastBlocked = now;
      post({ __frame_blocked: true, kind });
    }
    let byKey = false;
    const noteInput = (ev) => {
      if (!ev.repeat) byKey = ev.type === "keydown";
    };
    const OUTSIDE = /^https?:$/;
    const APP = /^(mailto|tel|sms):$/;
    function onOutsideLink(ev) {
      if (ev.type === "auxclick" && ev.button !== 1) return;
      const el = linkOf(ev);
      const href = el && hrefOf(el);
      if (!el || !href || href.trim()[0] === "#") return;
      const url = urlOf(href);
      if (!url || !(OUTSIDE.test(url.protocol) || APP.test(url.protocol)) || url.origin === location.origin) return;
      Event.prototype.preventDefault.call(ev);
      post({ __frame_nav: true, url: url.href, rawHref: href, newTab: opensElsewhere(ev, el), ...asksNewTab(ev) ? { newTabGesture: true } : {}, ...ev.isTrusted ? { byKey } : {} });
    }
    function onFragmentLink(ev) {
      if (prevented(ev) || ev.type === "auxclick" && ev.button !== 1) return;
      const el = linkOf(ev);
      const href = el && hrefOf(el);
      if (!el || !href || href[0] !== "#" || href.length < 2) return;
      const url = urlOf(href);
      if (url && url.origin === location.origin) post({ __frame_nav: true, url: url.href, rawHref: href, newTab: asksNewTab(ev) || ev.altKey });
    }
    function onBasedFragment(ev) {
      if (prevented(ev)) return;
      const el = linkOf(ev);
      if (!el || !plainClick(ev, el) || el.hasAttribute("download")) return;
      const href = hrefOf(el)?.trim();
      if (!href || href[0] !== "#" || !["", "_self"].includes((el.getAttribute("target") ?? "").toLowerCase())) return;
      const here = urlOf(href, location.href);
      const based = urlOf(href);
      if (!here || !based || here.href === based.href) return;
      ev.preventDefault();
      location.assign(here.href);
    }
    function openInArtifact(url) {
      const root = pageRoot();
      if (!root) return;
      const fromRoot = !url.pathname.startsWith("/_");
      const to = fromRoot ? new URL(`.${url.pathname}${url.search}${url.hash}`, root) : url;
      const toPath = to.pathname.replace(VERSIONED, "").replace(/(^|\/)index\.html$/, "$1");
      const samePage = to.search === "" && VERSIONED.test(to.pathname) && toPath === pagePath;
      if (samePage && (fromRoot || to.hash !== "")) location.assign(new URL(to.hash || "#", location.href).href);
      else if (samePage || !VERSIONED.test(to.pathname)) blocked("link");
      else if (/\.html?$|\/$/i.test(to.pathname)) void openIfThere(to.href);
      else blocked(fromRoot ? "link" : "file");
    }
    async function openIfThere(href) {
      try {
        if ((await fetch(href, { method: "HEAD" })).ok) {
          location.assign(href);
          return;
        }
      } catch {
      }
      blocked("link");
    }
    function onArtifactLink(ev) {
      if (prevented(ev) || !pageRoot() || nested) return;
      const el = linkOf(ev);
      const href = el && hrefOf(el)?.trim();
      if (!el || !href) return;
      const newTab = opensNewTab(ev, el);
      if (href[0] === "#") {
        if (newTab) {
          ev.preventDefault();
          location.assign(new URL(href, location.href).href);
        }
        return;
      }
      const url = urlOf(href);
      if (!url || url.host !== location.host) return;
      if (newTab) {
        ev.preventDefault();
        openInArtifact(url);
        return;
      }
      const sameDocument = url.hash !== "" && url.pathname === location.pathname && url.search === location.search;
      const leaves = !VERSIONED.test(url.pathname) && !/^\/_(?!f(\/|$))/.test(url.pathname) && !sameDocument;
      if (leaves && plainClick(ev, el) && !el.hasAttribute("download") && ["", "_self"].includes(targetOf(el))) unlessRouted(ev, url, () => openInArtifact(url));
    }
    const navigation = window.navigation;
    const routed = /* @__PURE__ */ new WeakSet();
    let watchedProto = null;
    function unlessRouted(ev, url, fallback) {
      const proto = window.NavigateEvent?.prototype;
      if (!(navigation instanceof EventTarget) || !proto || typeof proto.intercept !== "function") {
        ev.preventDefault();
        fallback();
        return;
      }
      if (watchedProto !== proto) {
        watchedProto = proto;
        const intercept = proto.intercept;
        proto.intercept = function(...args) {
          intercept.apply(this, args);
          routed.add(this);
        };
      }
      const onNavigate = (event) => {
        const nav = event;
        if (nav.destination.url !== url.href) return;
        navigation.removeEventListener("navigate", onNavigate);
        queueMicrotask(() => {
          if (routed.has(nav) || prevented(nav) || prevented(ev)) return;
          nav.preventDefault();
          fallback();
        });
      };
      navigation.addEventListener("navigate", onNavigate);
      setTimeout(() => navigation.removeEventListener("navigate", onNavigate), 1e3);
    }
    function onPdfLink(ev) {
      if (prevented(ev)) return;
      const el = linkOf(ev);
      const href = el && hrefOf(el)?.trim();
      if (!el || !href || el.hasAttribute("download") || !plainClick(ev, el)) return;
      const target = targetOf(el);
      if (!["", "_self", "_blank"].includes(target) || target !== "_blank" && !isChromium) return;
      const url = urlOf(href);
      if (!url || url.origin !== location.origin || !/\.pdf$/i.test(url.pathname)) return;
      ev.preventDefault();
      blocked("file");
    }
    function watchNavigations() {
      if (!(navigation instanceof EventTarget) || !("currentEntry" in navigation)) return;
      const web = /^https?:$/;
      const caught = /^(https?|about|data|blob):$/;
      navigation.addEventListener("navigate", (event) => {
        const nav = event;
        if (nav.defaultPrevented || !nav.cancelable || nav.navigationType === "traverse" || nav.downloadRequest !== null) return;
        const url = urlOf(nav.destination.url);
        if (!url || !(isChromium || caught.test(url.protocol)) || url.protocol === location.protocol && url.host === location.host) return;
        nav.preventDefault();
        const source = nav.sourceElement;
        const form = nav.formData !== null || (source === void 0 ? web.test(url.protocol) && url.search !== "" : source !== null && source.localName === "form");
        if (!form && (web.test(url.protocol) || APP.test(url.protocol))) post({ __frame_nav: true, url: url.href, rawHref: url.href, newTab: false });
        else if (navigator.userActivation?.isActive !== false) blocked(form ? "form" : "link");
      });
    }
    if (framed && !nested) {
      addEventListener("keydown", noteInput, true);
      addEventListener("pointerdown", noteInput, true);
      addEventListener("click", onOutsideLink, true);
      addEventListener("auxclick", onOutsideLink, true);
      addEventListener("click", onFragmentLink);
      addEventListener("auxclick", onFragmentLink);
      addEventListener("click", onBasedFragment);
      addEventListener("click", onArtifactLink);
      addEventListener("click", onPdfLink);
      watchNavigations();
    }
    const HOST_KEY_FLAGS = ["meta", "ctrl", "shift", "alt", "skipInEditable"];
    function readHostKey(value) {
      if (!isRecord(value) || typeof value.id !== "string" || !/^[a-z0-9_]{1,48}$/.test(value.id)) return null;
      if (typeof value.key !== "string" || value.key.length < 1 || value.key.length > 32) return null;
      if (Object.keys(value).some((k) => k !== "id" && k !== "key" && !HOST_KEY_FLAGS.includes(k))) return null;
      const out = { id: value.id, key: value.key };
      for (const flag of HOST_KEY_FLAGS) {
        if (value[flag] === true) out[flag] = true;
        else if (value[flag] !== void 0) return null;
      }
      const withCommand = out.meta === true || out.ctrl === true;
      const altLetter = out.alt === true && !out.shift && out.skipInEditable === true && /^Key[A-Z]$/.test(out.key);
      const functionKey = !out.shift && !out.alt && /^F([1-9]|1\d|2[0-4])$/.test(out.key);
      return withCommand || altLetter || functionKey ? out : null;
    }
    const onlyAlt = (k) => k.alt === true && !k.meta && !k.ctrl;
    function letterOf(ev) {
      if (/^[ -~]$/.test(ev.key)) return /^[a-z]$/i.test(ev.key) ? ev.key.toUpperCase() : null;
      if (ev.keyCode >= 65 && ev.keyCode <= 90) return String.fromCharCode(ev.keyCode);
      return /^Key[A-Z]$/.test(ev.code) ? ev.code.slice(3) : null;
    }
    const TYPING_FIELD = "input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=reset],[type=image]),textarea,select";
    function typingIn(ev) {
      if (document.designMode === "on") return true;
      const at = ev.composedPath()[0] ?? ev.target;
      return at instanceof Element && (at.closest(TYPING_FIELD) !== null || at instanceof HTMLElement && at.isContentEditable);
    }
    function inWaitingField(ev) {
      const at = ev.composedPath()[0] ?? ev.target;
      return at instanceof HTMLInputElement && at.hasAttribute("data-frame-waiting-field") && at.value === "";
    }
    function hostKeyPressed(ev, keys) {
      if (ev.isComposing || ev.keyCode === 229 || typeof ev.key !== "string") return null;
      return keys.find((k) => {
        if (ev.metaKey !== (k.meta === true) || ev.ctrlKey !== (k.ctrl === true) || ev.shiftKey !== (k.shift === true) || ev.altKey !== (k.alt === true)) return false;
        if (k.alt && k.ctrl && ev.getModifierState?.("AltGraph")) return false;
        const letter = /^Key([A-Z])$/.exec(k.key)?.[1];
        const same = !k.alt ? ev.key.toLowerCase() === k.key.toLowerCase() : letter && !k.meta ? letterOf(ev) === letter : ev.code.toLowerCase() === k.key.toLowerCase();
        return same && (!k.skipInEditable || !typingIn(ev) || onlyAlt(k) && inWaitingField(ev));
      }) ?? null;
    }
    let hostKeys = [];
    function takeHostKeys(value) {
      hostKeys = Array.isArray(value) ? value.slice(0, 16).map(readHostKey).filter((k) => k !== null) : [];
    }
    const sendHostKey = (ev, k) => {
      ev.preventDefault();
      if (!ev.repeat) setTimeout(() => post({ __frame_host_key: true, id: k.id }), 0);
    };
    function onHostKeyFirst(ev) {
      const k = hostKeyPressed(ev, hostKeys.filter(onlyAlt));
      if (!k || ev.defaultPrevented || document.fullscreenElement) return;
      ev.stopImmediatePropagation();
      sendHostKey(ev, k);
    }
    function onHostKeyLast(ev) {
      const k = hostKeyPressed(ev, hostKeys.filter((key) => !onlyAlt(key)));
      if (k && !ev.defaultPrevented && !document.fullscreenElement) sendHostKey(ev, k);
    }
    const focusedElement = () => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    };
    function closesOnEscape(roots) {
      if (document.fullscreenElement || document.pointerLockElement) return true;
      return ["dialog:modal", "[popover]:not([popover=manual]):popover-open"].some((selector) => {
        try {
          return roots.some((root) => root.querySelector(selector) !== null);
        } catch {
          return false;
        }
      });
    }
    function passUnusedEscape() {
      let pressed;
      let changes;
      let focus = null;
      const used = (records) => records.some(({ attributeName, target }) => attributeName === null || !attributeName.includes("focus") && target !== document.documentElement && target !== document.body);
      const settle = (ev) => {
        queueMicrotask(() => {
          if (ev !== pressed) return;
          const changed = used(changes?.takeRecords() ?? []);
          changes?.disconnect();
          pressed = void 0;
          if (!changed && !ev.defaultPrevented && focus === focusedElement()) post({ __frame_embed_escape: true });
        });
      };
      addEventListener(
        "keydown",
        (ev) => {
          if (ev.key !== "Escape" || ev.repeat || ev.isComposing || ev.keyCode === 229 || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
          changes?.disconnect();
          pressed = void 0;
          const roots = [document, ...ev.composedPath().filter((at) => at instanceof ShadowRoot)];
          if (typingIn(ev) || closesOnEscape(roots)) return;
          pressed = ev;
          focus = focusedElement();
          changes = new MutationObserver((records) => {
            if (!used(records)) return;
            changes?.disconnect();
            pressed = void 0;
          });
          for (const root of roots) changes.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
          removeEventListener("keydown", settle);
          addEventListener("keydown", settle);
        },
        true
      );
    }
    fromShell.set("__frame_leave_field", () => {
      heldFocus = null;
      const el = focusedElement();
      if (el instanceof HTMLElement && (el.closest(TYPING_FIELD) !== null || el.isContentEditable)) el.blur();
    });
    const FOCUSABLE = "a[href],area[href],button,input:not([type=hidden]),select,textarea,iframe,object,embed,summary,audio[controls],video[controls],[contenteditable]:not([contenteditable=false]),[tabindex]";
    const TAB_STOP_DELAY_MS = 200;
    const scroller = () => document.scrollingElement ?? document.documentElement;
    const scrollsOwnBox = (el) => {
      const style = getComputedStyle(el);
      return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight || /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth;
    };
    function windowScrolls() {
      const root = scroller();
      const style = getComputedStyle(root);
      const hidden = (axis) => /hidden|clip/.test(axis);
      const down = root.scrollHeight > root.clientHeight && !hidden(style.overflowY);
      const across = root.scrollWidth > root.clientWidth && !hidden(style.overflowX);
      return down || across || document.body !== null && scrollsOwnBox(document.body);
    }
    function tabReachesSomething() {
      if (document.querySelector(FOCUSABLE)) return true;
      for (const el of document.body?.querySelectorAll("*") ?? []) {
        if (el.shadowRoot || el.localName.includes("-") || scrollsOwnBox(el)) return true;
      }
      return false;
    }
    function keepTabStop() {
      if (!isChromium || matchMedia("(pointer: coarse)").matches) return;
      let ours = null;
      let ring = false;
      let timer = null;
      let done = false;
      let keptScroll2 = null;
      let pointing = false;
      const showRing = (on) => {
        if (on === ring) return;
        ring = on;
        post({ __frame_page_ring: on });
      };
      const leave = () => {
        done = true;
        showRing(false);
        if (timer) clearTimeout(timer);
        watcher.disconnect();
        sizes.disconnect();
      };
      const check = () => {
        timer = null;
        const body = document.body;
        if (done || !body) return;
        if (body !== ours && body.hasAttribute("tabindex")) return leave();
        const want = windowScrolls() && !tabReachesSomething();
        if (want === (body === ours)) return;
        if (want) body.setAttribute("tabindex", "0");
        else {
          body.removeAttribute("tabindex");
          showRing(false);
        }
        ours = want ? body : null;
        watcher.takeRecords();
      };
      const later = () => {
        if (!done && !timer) timer = setTimeout(check, TAB_STOP_DELAY_MS);
      };
      const watcher = new MutationObserver((records) => {
        if (records.some((r) => r.target === document.body && r.attributeName === "tabindex")) leave();
        else later();
      });
      const sizes = new ResizeObserver(later);
      watcher.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["tabindex", "href", "controls", "contenteditable"] });
      sizes.observe(document.documentElement);
      const keepScroll = () => {
        if (pointing) return;
        const root = scroller();
        keptScroll2 = { top: root.scrollTop, left: root.scrollLeft };
        setTimeout(() => keptScroll2 = null, 0);
      };
      addEventListener("resize", later);
      addEventListener("focus", keepScroll);
      addEventListener(
        "keydown",
        (ev) => {
          if (done) return;
          if (ev.key === "Tab") keepScroll();
          else if (ours?.matches(":focus-visible")) showRing(true);
        },
        true
      );
      addEventListener(
        "pointerdown",
        () => {
          pointing = true;
          setTimeout(() => pointing = false, 0);
        },
        true
      );
      document.addEventListener("load", later, true);
      document.addEventListener(
        "focus",
        (ev) => {
          if (done) return;
          if (keptScroll2 && ev.target === ours) scroller().scrollTo({ ...keptScroll2, behavior: "instant" });
          keptScroll2 = null;
          showRing(ev.target === ours && ours?.matches(":focus-visible") === true);
        },
        true
      );
      document.addEventListener("blur", () => showRing(false), true);
      void document.fonts?.ready.then(later, () => {
      });
      later();
    }
    const PRINT_LOOK_MS = 250;
    const PRINT_SETTLE_LIMIT_MS = 5e4;
    let printUndo = [];
    let printTimer;
    let sentToPrint = false;
    function* styleParts(sources) {
      for (const source of sources) {
        const own = source;
        if (own.media instanceof MediaList) yield own.media;
        if (own.style instanceof CSSStyleDeclaration) yield own.style;
        const inner = source instanceof CSSImportRule ? source.styleSheet : source;
        let rules;
        try {
          rules = inner?.cssRules;
        } catch {
        }
        if (rules) yield* styleParts(Array.from(rules));
      }
    }
    function answerAsOnPaper(media, undo) {
      const written = media.mediaText;
      if (!/print|screen|height|orientation|aspect/.test(written)) return;
      const holds = matchMedia(written.replace(/print/g, "all").replace(/screen/g, "tty")).matches;
      media.mediaText = holds ? "all" : "not all";
      undo.push(() => {
        media.mediaText = written;
      });
    }
    function pinViewportHeights(style, undo) {
      for (const name of Array.from(style)) {
        const written = style.getPropertyValue(name);
        if (!/\d[dsl]?vh/.test(written)) continue;
        const priority = style.getPropertyPriority(name);
        style.setProperty(name, written.replace(/([\d.]+)[dsl]?vh/g, (_all, amount) => `${Number(amount) * innerHeight / 100}px`), priority);
        undo.push(() => style.setProperty(name, written, priority));
      }
    }
    function unrollScrollers(undo) {
      for (const box of document.querySelectorAll("body, body *")) {
        if (!(box instanceof HTMLElement) || box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
        const { height, maxHeight } = box.style;
        box.style.height = "auto";
        box.style.maxHeight = "none";
        undo.push(() => {
          box.style.height = height;
          box.style.maxHeight = maxHeight;
        });
      }
    }
    function asOnPaper(undo) {
      const parts = [...styleParts([...document.styleSheets, ...document.adoptedStyleSheets ?? []])];
      for (const el of document.querySelectorAll("[style*=vh]")) if (el instanceof HTMLElement || el instanceof SVGElement) parts.push(el.style);
      for (const part of parts) {
        if (part instanceof MediaList) answerAsOnPaper(part, undo);
        else pinViewportHeights(part, undo);
      }
      unrollScrollers(undo);
    }
    function cutIntoSheets(undo) {
      const topOf = (el) => el.getBoundingClientRect().top + scrollY;
      const breaks = [];
      const starts = [0];
      for (const el of document.body?.querySelectorAll("*") ?? []) {
        if (!(el instanceof HTMLElement) || getComputedStyle(el).breakBefore !== "page") continue;
        const top = topOf(el);
        if (top > starts[starts.length - 1]) {
          breaks.push(el);
          starts.push(top);
        }
      }
      const end = document.documentElement.scrollHeight;
      const page = Math.ceil(Math.max(...starts.map((top, i) => (starts[i + 1] ?? end) - top)));
      breaks.forEach((el, i) => {
        const written = el.style.marginTop;
        undo.push(() => {
          el.style.marginTop = written;
        });
        el.style.marginTop = `${page}px`;
        const marginStart = topOf(el) - page;
        el.style.marginTop = `${(i + 1) * page - marginStart}px`;
      });
      return { h: (breaks.length + 1) * page, page };
    }
    function unprint() {
      clearTimeout(printTimer);
      removeEventListener("pointerdown", unprint, true);
      const steps = printUndo;
      printUndo = [];
      while (steps.length) steps.pop()();
    }
    function layOutForPrint(request) {
      unprint();
      sentToPrint = false;
      const undo = printUndo;
      undo.push(() => dispatchEvent(new CustomEvent("afterprint", { detail: sentToPrint })));
      for (const el of document.querySelectorAll("*")) {
        const { scrollTop } = el;
        if (scrollTop)
          undo.push(() => {
            el.scrollTop = scrollTop;
          });
      }
      const root = document.documentElement.style;
      for (const [name, value] of [
        ["scrollbar-width", "none"],
        ["print-color-adjust", "exact"]
      ]) {
        const written = root.getPropertyValue(name);
        const priority = root.getPropertyPriority(name);
        root.setProperty(name, value);
        undo.push(() => root.setProperty(name, written, priority));
      }
      const body = document.body;
      const wasInert = body?.inert ?? false;
      const letGo = () => {
        if (body) body.inert = wasInert;
      };
      if (body) {
        body.inert = true;
        undo.push(letGo);
      }
      asOnPaper(undo);
      dispatchEvent(new Event("beforeprint"));
      const giveUpAt = Date.now() + PRINT_SETTLE_LIMIT_MS;
      let lastHeight = -1;
      const look = () => {
        asOnPaper(undo);
        const height = document.querySelector("[aria-busy=true]") ? -1 : document.documentElement.scrollHeight;
        const still = height !== -1 && height === lastHeight;
        lastHeight = height;
        if (!still && Date.now() < giveUpAt) {
          printTimer = setTimeout(look, PRINT_LOOK_MS);
          return;
        }
        const sheets = cutIntoSheets(undo);
        printTimer = setTimeout(() => {
          letGo();
          sentToPrint = true;
          post({ __frame_print_ready: true, request, ...sheets });
          addEventListener("pointerdown", unprint, true);
        }, PRINT_LOOK_MS);
      };
      printTimer = setTimeout(look, PRINT_LOOK_MS);
    }
    fromShell.set("__frame_chrome_cmd", (m) => {
      if (m.cmd === "export" && m.format === "print" && typeof m.request === "string") layOutForPrint(m.request);
    });
    fromShell.set("__frame_print_done", (m) => {
      sentToPrint = m.printed === true;
      unprint();
    });
    let shellHidden = false;
    let heldFocus = null;
    const guardedWindows = /* @__PURE__ */ new WeakSet();
    const isElement = (value) => isRecord(value) && value.nodeType === 1;
    const takesTyping = (el) => el.matches(TYPING_FIELD) || el.isContentEditable === true;
    function holdFocus(target, method) {
      heldFocus = isElement(target) && target.isConnected && target !== target.ownerDocument.body && takesTyping(target) ? target : null;
      const field = target;
      if (method === "select" && typeof field.setSelectionRange === "function") {
        try {
          field.setSelectionRange(0, (field.value ?? "").length);
        } catch {
        }
      }
    }
    function guardFocus(win) {
      if (guardedWindows.has(win)) return;
      guardedWindows.add(win);
      const wrap = (owner, method) => {
        const original = owner ? Reflect.get(owner, method) : void 0;
        if (!owner || typeof original !== "function") return;
        Reflect.set(owner, method, function(...args) {
          if (!shellHidden || document.hasFocus() || navigator.userActivation?.isActive === true) return Reflect.apply(original, this, args);
          holdFocus(this, method);
          return void 0;
        });
      };
      if (/\{\s*\[native code\]\s*\}$/.test(String(win.focus))) wrap(win, "focus");
      for (const kind of [win.HTMLElement, win.SVGElement, win.MathMLElement]) wrap(kind?.prototype, "focus");
      wrap(win.HTMLInputElement?.prototype, "select");
      wrap(win.HTMLTextAreaElement?.prototype, "select");
      const guardFrame = (el) => {
        try {
          const inner = el.localName === "iframe" ? el.contentWindow : null;
          if (inner?.document) guardFocus(inner);
        } catch {
        }
      };
      win.document.addEventListener("load", (ev) => isElement(ev.target) && guardFrame(ev.target), true);
      for (const el of win.document.querySelectorAll("iframe")) guardFrame(el);
    }
    function keepHeldFocus() {
      document.addEventListener("focusin", () => heldFocus = null, true);
      document.addEventListener("pointerdown", (ev) => {
        if (!replayed.has(ev)) heldFocus = null;
      }, true);
      addEventListener("focus", () => {
        const el = heldFocus;
        heldFocus = null;
        const active = document.activeElement;
        if (!el || active && active !== document.body) return;
        setTimeout(() => {
          const now = document.activeElement;
          if (!el.isConnected || now && now !== document.body) return;
          try {
            el.focus({ preventScroll: true });
          } catch {
          }
        }, 0);
      });
    }
    function takeInit(init) {
      if (!isRecord(init)) return;
      takeHostKeys(init.hostKeys);
      if (typeof init.hostVisible === "boolean") shellHidden = !init.hostVisible;
    }
    takeInit(w.__openArtifactsShellInit);
    fromShell.set("__frame_init", (m) => takeInit(m.__frame_init));
    fromShell.set("__frame_host_visible", (m) => {
      const shown = isRecord(m.__frame_host_visible) ? m.__frame_host_visible.visible : void 0;
      if (typeof shown === "boolean") shellHidden = !shown;
    });
    const TAP_RULES = "a[href],button,input,label,select,summary,textarea,[role=button],[role=checkbox],[role=link],[role=listbox],[role=menu],[role=radio],[role=switch],[role=tab]{touch-action:manipulation}";
    function pageLayers() {
      const out = [];
      const walk = (rules, parent, unsure) => {
        for (const rule of rules) {
          if (rule instanceof CSSStyleRule) continue;
          if (rule instanceof CSSLayerBlockRule && !rule.name && !rule.cssText.includes("touch-action")) continue;
          const conditional = unsure || rule instanceof CSSConditionRule || rule instanceof CSSImportRule && (rule.media.length > 0 || !!rule.supportsText);
          let names = [];
          if (rule instanceof CSSLayerStatementRule) names = [...rule.nameList];
          else if (rule instanceof CSSLayerBlockRule) names = [rule.name];
          else if (rule instanceof CSSImportRule) names = [rule.layerName];
          let inside = parent;
          for (const name of names) {
            if (typeof name !== "string") continue;
            out.push({ name: parent + name, unsure: conditional || !name });
            inside = `${parent}${name}.`;
          }
          let nested2;
          try {
            nested2 = rule instanceof CSSImportRule ? rule.styleSheet?.cssRules : rule.cssRules;
          } catch {
          }
          if (nested2) walk(Array.from(nested2), inside, conditional);
        }
      };
      for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets.filter((s) => s !== tapSheet)]) {
        const conditional = sheet.media.length > 0 || sheet.disabled;
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
        }
        if (rules) walk(Array.from(rules), "", conditional);
      }
      return out;
    }
    function tapLayerSpot(layers) {
      let spot = "";
      for (; ; ) {
        const first = layers.find((l) => !spot || l.name.startsWith(`${spot}.`));
        if (!first) return spot;
        if (first.unsure) return null;
        spot = first.name;
      }
    }
    let tapSheet = null;
    function tapsAtOnce() {
      const sheet = new CSSStyleSheet();
      tapSheet = sheet;
      let written = null;
      let queued = false;
      const update = () => {
        queued = false;
        const others = document.adoptedStyleSheets.filter((s) => s !== sheet);
        if (document.adoptedStyleSheets[others.length] !== sheet) document.adoptedStyleSheets = [...others, sheet];
        const spot = tapLayerSpot(pageLayers());
        const text = spot === null ? "" : `@layer ${spot ? `${spot}.frame-tap` : ""}{${TAP_RULES}}`;
        if (text !== written) {
          written = text;
          sheet.replaceSync(text);
        }
      };
      const later = () => {
        if (queued) return;
        queued = true;
        requestIdleCallback(update, { timeout: 500 });
      };
      for (const type of ["load", "error", "DOMContentLoaded", "pointerdown"]) document.addEventListener(type, later, true);
      later();
    }
    function tapsAtOnceOnTouch() {
      if (!matchMedia("(pointer: coarse), (hover: none)").matches || CSS.supports("-webkit-touch-callout", "default")) return;
      if (!("CSSLayerBlockRule" in window) || !("requestIdleCallback" in window)) return;
      const check = () => {
        if (innerWidth <= screen.width && !navigator.userAgent.includes("X11; Linux")) return;
        removeEventListener("resize", check);
        tapsAtOnce();
      };
      addEventListener("resize", check);
      check();
    }
    const MODULE_LOAD_MS = 15e3;
    const earlyErrors = [];
    const noteEarlyError = (error) => {
      if (earlyErrors.length < 10) earlyErrors.push(error instanceof Error ? error.message : String(error));
    };
    const onEarlyError = (ev) => noteEarlyError(ev.message);
    const onEarlyRejection = (ev) => noteEarlyError(ev.reason);
    function onDemand(slot, src, takesErrors = false) {
      let handle = null;
      let waiting = null;
      return (command) => {
        if (handle) return handle(command);
        if (waiting) {
          if (waiting.length < 32) waiting.push(command);
          return;
        }
        waiting = [command];
        let over = false;
        const done = () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          Reflect.deleteProperty(window, slot);
          if (!handle) waiting = null;
        };
        const timer = setTimeout(done, MODULE_LOAD_MS);
        Object.defineProperty(window, slot, {
          configurable: true,
          value: (start) => {
            if (handle || over) return;
            if (takesErrors) {
              removeEventListener("error", onEarlyError);
              removeEventListener("unhandledrejection", onEarlyRejection);
            }
            const started = start({ send: post, errors: takesErrors ? earlyErrors.splice(0) : [] });
            handle = started;
            const queued = waiting ?? [];
            waiting = null;
            done();
            for (const m of queued) started(m);
          }
        });
        const script = document.createElement("script");
        script.src = src;
        script.async = true;
        const gone = () => {
          script.remove();
          done();
        };
        script.addEventListener("load", gone);
        script.addEventListener("error", gone);
        (document.head || document.documentElement).append(script);
      };
    }
    const review = onDemand("__openArtifactsReview", "/_runtime/open-artifacts-review.js", true);
    fromShell.set("__fr_cmd", (m) => {
      if (isRecord(m.__fr_cmd)) review(m.__fr_cmd);
    });
    const translation = onDemand("__openArtifactsTranslate", "/_runtime/open-artifacts-translate.js");
    fromShell.set("__ft_cmd", (m) => {
      if (isRecord(m.__ft_cmd)) translation(m.__ft_cmd);
    });
    fromShell.set("__ft_xlr", (m) => {
      if (isRecord(m.__ft_xlr)) translation({ action: "reply", reply: m.__ft_xlr });
    });
    if (framed && !nested) {
      addEventListener("keydown", onHostKeyFirst, true);
      addEventListener("keydown", onHostKeyLast);
      passUnusedEscape();
      keepTabStop();
      guardFocus(window);
      keepHeldFocus();
      tapsAtOnceOnTouch();
      addEventListener("error", onEarlyError);
      addEventListener("unhandledrejection", onEarlyRejection);
    }
  })();
})();
