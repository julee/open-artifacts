"use strict";
(() => {
  // packages/server-sdk/src/frame/client/page/translator-codes.ts
  var TRADITIONAL_CHINESE = /* @__PURE__ */ new Set(["tw", "hk", "mo"]);
  var languageOf = (tag) => (tag ?? "").toLowerCase().split("-")[0];
  function translatorName(tag) {
    const [language, place = ""] = tag.toLowerCase().split("-");
    if (language === "nb") return "no";
    return language === "zh" && TRADITIONAL_CHINESE.has(place) ? "zh-Hant" : tag;
  }
  var comparable = (tag) => translatorName(languageOf(tag));
  function pairsToAsk(source, target) {
    const written = { sourceLanguage: source, targetLanguage: target };
    const known = { sourceLanguage: translatorName(source), targetLanguage: translatorName(target) };
    return known.sourceLanguage === source && known.targetLanguage === target ? [written] : [known, written];
  }

  // packages/server-sdk/src/frame/client/translate.ts
  (() => {
    "use strict";
    const w = window;
    const TEXT_MS = 1e4;
    const HOST_TEXT_MAX = 1e5;
    const CREATE_MS = 6e4;
    const AVAILABILITY_MS = 2500;
    const DETECT_MS = 5e3;
    const SAMPLE_CHARS = 1e3;
    const NODE_CHARS = 2e3;
    const SAMPLE_NODES = 500;
    const VISIBLE_LETTERS = 2e4;
    const DETECT_MIN_LETTERS = 200;
    const TAG = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/;
    const NOT_TEXT = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "IFRAME"]);
    const KEPT_AS_IS = ".notranslate, code, pre, kbd, samp, var";
    const RIGHT_TO_LEFT_SCRIPTS = /* @__PURE__ */ new Set(["adlm", "arab", "aran", "hebr", "nkoo", "rohg", "syrc", "thaa"]);
    const WRITES_IN = { Jpan: ["Hani", "Hira", "Kana"], Kore: ["Hang"], Hans: ["Hani"], Hant: ["Hani"] };
    const LATIN_OR_COMMON = /[\p{scx=Latn}\p{scx=Zyyy}]/u;
    const squash = (text) => text.replace(/\s+/g, " ").trim();
    function directionOf(tag) {
      let script = tag.split("-")[1];
      if (!script || !/^[a-z]{4}$/i.test(script)) {
        try {
          script = new Intl.Locale(tag).maximize().script;
        } catch {
          script = void 0;
        }
      }
      return script && RIGHT_TO_LEFT_SCRIPTS.has(script.toLowerCase()) ? "rtl" : "ltr";
    }
    function deadline(promise, ms) {
      let timer;
      let settled = false;
      let expire = () => {
      };
      const late = new Promise((resolve) => {
        expire = () => resolve("timeout");
      });
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(expire, ms);
      };
      const stop = () => {
        settled = true;
        clearTimeout(timer);
      };
      promise.then(stop, stop);
      arm();
      return { result: Promise.race([promise, late]).finally(stop), extend: () => settled ? void 0 : arm() };
    }
    const within = (promise, ms) => deadline(promise, ms).result;
    function percentOf(ev) {
      const { loaded, total } = ev;
      if (typeof loaded !== "number" || !Number.isFinite(loaded) || loaded < 0) return null;
      if (typeof total === "number" && Number.isFinite(total) && total > 1 && loaded <= total) return Math.round(loaded / total * 100);
      return loaded <= 1 ? Math.round(loaded * 100) : null;
    }
    const before = /* @__PURE__ */ new Map();
    const ours = /* @__PURE__ */ new WeakMap();
    const attrsBefore = { lang: /* @__PURE__ */ new Map(), dir: /* @__PURE__ */ new Map() };
    const attrsOurs = { lang: /* @__PURE__ */ new WeakMap(), dir: /* @__PURE__ */ new WeakMap() };
    const keptAsIs = (el) => el.closest("[translate]")?.getAttribute("translate")?.toLowerCase() === "no" || el.closest(KEPT_AS_IS) !== null;
    const beingEdited = (node) => document.designMode === "on" || !!node.parentElement?.closest('[contenteditable]:not([contenteditable="false" i])');
    const ownWords = (node) => (node.data === ours.get(node) ? before.get(node) : void 0) ?? node.data;
    function words(keep, most = Infinity) {
      const found = [];
      if (!document.body) return found;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent || NOT_TEXT.has(parent.tagName.toUpperCase()) || keptAsIs(parent) || !/\S/.test(node.data)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      while (found.length < most) {
        const node = walker.nextNode();
        if (!node) break;
        if (!keep || keep(node)) found.push(node);
      }
      return found;
    }
    function declaredFor(node) {
      const holder = node.parentElement?.closest("body [lang]");
      if (!holder) return null;
      return comparable(attrsBefore.lang.has(holder) ? attrsBefore.lang.get(holder) : holder.getAttribute("lang"));
    }
    function scriptLetters(tag) {
      try {
        const script = new Intl.Locale(tag).maximize().script;
        if (!script) return null;
        return new RegExp((WRITES_IN[script] ?? [script]).map((s) => `\\p{scx=${s}}`).join("|"), "u");
      } catch {
        return null;
      }
    }
    function letterCount(source, target) {
      const targetLetters = scriptLetters(target);
      const fromEnglish = comparable(source) === "en";
      const intoEnglish = comparable(target) === "en";
      return (node) => {
        const letters = ownWords(node).slice(0, NODE_CHARS).match(/\p{L}/gu) ?? [];
        if (!intoEnglish && declaredFor(node) === comparable(target)) return { own: 0, readers: letters.length, rest: 0 };
        let readers = 0;
        let rest = 0;
        if (fromEnglish) {
          for (const letter of letters) {
            if (LATIN_OR_COMMON.test(letter)) continue;
            if (targetLetters?.test(letter)) readers++;
            else rest++;
          }
        }
        return { own: letters.length - readers - rest, readers, rest };
      };
    }
    const worthIt = (n) => n.own > 0 && n.own >= 3 * (3 * n.readers + n.rest);
    function toTranslate(source, target, most) {
      const count = letterCount(source, target);
      return words((node) => !beingEdited(node) && worthIt(count(node)), most);
    }
    async function inTargetAlready(source, target) {
      const count = letterCount(source, target);
      const bodySaysOther = comparable(document.body?.lang || source) !== comparable(source);
      let room = VISIBLE_LETTERS;
      const seen = [];
      for (const node of words(void 0, SAMPLE_NODES)) {
        const visible = node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        if (!visible || bodySaysOther && declaredFor(node) === null) continue;
        room -= Math.min(node.length, NODE_CHARS);
        if (room <= 0) break;
        seen.push({ node, ...count(node) });
      }
      const sum = (list, key) => list.reduce((n, e) => n + e[key], 0);
      const marked = seen.filter((e) => declaredFor(e.node) === comparable(source));
      if (sum(seen, "readers") > sum(seen, "own") || sum(marked, "readers") > sum(marked, "own")) return true;
      if (sum(marked, "rest") > 0 && !marked.some(worthIt)) return true;
      const judged = marked.length ? marked : seen;
      if (comparable(document.documentElement.lang) !== "en" || !scriptLetters(target)?.test("a") || sum(judged, "own") < DETECT_MIN_LETTERS) return false;
      return comparable(await detect(judged.map((e) => e.node), 0.9)) === comparable(target);
    }
    function setAttr(name, elements, value) {
      for (const el of elements) {
        if (!el.isConnected || keptAsIs(el)) continue;
        const current = el.getAttribute(name);
        if (!attrsBefore[name].has(el) || current !== attrsOurs[name].get(el)) attrsBefore[name].set(el, current);
        el.setAttribute(name, value);
        attrsOurs[name].set(el, value);
      }
    }
    function markAs(target, written) {
      const root = document.documentElement;
      const langs = /* @__PURE__ */ new Set([root]);
      const dirs = /* @__PURE__ */ new Set([root]);
      for (const node of written) {
        if (!node.isConnected) continue;
        const lang = node.parentElement?.closest("[lang]");
        const dir = node.parentElement?.closest("[dir]");
        if (lang) langs.add(lang);
        if (dir) dirs.add(dir);
      }
      setAttr("lang", langs, target);
      setAttr("dir", dirs, directionOf(target));
    }
    function unmark() {
      for (const name of ["lang", "dir"]) {
        for (const [el, value] of attrsBefore[name]) {
          if (!el.isConnected || el.getAttribute(name) !== attrsOurs[name].get(el)) continue;
          if (value === null) el.removeAttribute(name);
          else el.setAttribute(name, value);
        }
        attrsBefore[name].clear();
      }
    }
    function putBack(only) {
      for (const [node, text] of before) {
        if (node.isConnected && node.data === ours.get(node) && (!only || only(node))) node.data = text;
      }
    }
    const editWatch = new MutationObserver(() => putBack(beingEdited));
    function putAllBack() {
      editWatch.disconnect();
      putBack();
      before.clear();
    }
    let detected = null;
    async function detect(nodes, confidence = 0.5) {
      const detector = w.LanguageDetector;
      if (!detector) return null;
      const sample = squash(nodes.map((n) => n.data.slice(0, NODE_CHARS)).join(" ")).slice(0, SAMPLE_CHARS);
      if (!sample) return null;
      if (detected?.sample === sample) return detected.lang;
      try {
        const made = await within(detector.create(), DETECT_MS);
        if (made === "timeout") return null;
        const results = await within(made.detect(sample), DETECT_MS);
        if (results === "timeout") return null;
        const best = results[0];
        const lang = best && typeof best.detectedLanguage === "string" && (best.confidence ?? 0) >= confidence ? best.detectedLanguage : null;
        detected = { sample, lang };
      } catch {
        detected = { sample, lang: null };
      }
      return detected.lang;
    }
    const pageLanguage = async () => document.documentElement.lang || detect(words(void 0, SAMPLE_NODES));
    async function firstUsable(translator, pairs) {
      for (const pair of pairs) if (/^(?:available|download)/.test(await translator.availability(pair))) return pair;
      return "unusable";
    }
    async function usablePair(source, target) {
      const translator = w.Translator;
      if (!translator) return "unusable";
      try {
        return await within(firstUsable(translator, pairsToAsk(source, target)), AVAILABILITY_MS);
      } catch {
        return "unusable";
      }
    }
    w.__openArtifactsTranslate?.(({ send }) => {
      const status = (s) => send({ __ft_status: s });
      let from = null;
      let translated = false;
      let busy = false;
      let lastId = Math.floor(Math.random() * 2 ** 31);
      const replies = /* @__PURE__ */ new Map();
      let hostDone = false;
      const hostEngine = {
        translate: (text) => new Promise((resolve, reject) => {
          if (hostDone || text.length > HOST_TEXT_MAX) return resolve("");
          const id = ++lastId;
          const timer = setTimeout(() => {
            replies.delete(id);
            hostDone = true;
            resolve("");
          }, TEXT_MS);
          replies.set(id, (reply) => {
            clearTimeout(timer);
            replies.delete(id);
            if (Array.isArray(reply.texts) && typeof reply.texts[0] === "string") return resolve(reply.texts[0]);
            if (reply.error === "cap") {
              hostDone = true;
              return resolve("");
            }
            const name = typeof reply.error === "string" && /^[A-Za-z][A-Za-z-]{0,39}$/.test(reply.error) ? reply.error : "unknown";
            reject(Object.assign(new Error("the translator failed"), { name }));
          });
          send({ __ft_xl: { id, texts: [text] } });
        })
      };
      async function browserEngine(source, target, lang) {
        const translator = w.Translator;
        const pair = translator ? await usablePair(source, target) : "unusable";
        if (!translator || typeof pair === "string") return pair === "timeout" ? "engine-timeout" : "engine-unavailable";
        let over = false;
        let lastPercent;
        let wait = null;
        const making = translator.create({
          ...pair,
          monitor(monitor) {
            const onProgress = (ev) => {
              if (over) return monitor.removeEventListener("downloadprogress", onProgress);
              wait?.extend();
              const percent = percentOf(ev);
              if (percent === lastPercent) return;
              lastPercent = percent;
              status({ state: "downloading", lang, ...percent === null ? {} : { progress: { done: percent, total: 100 } } });
            };
            monitor.addEventListener("downloadprogress", onProgress);
          }
        });
        wait = deadline(making, CREATE_MS);
        const made = await wait.result.finally(() => {
          over = true;
        });
        return made === "timeout" ? "engine-timeout" : made;
      }
      async function probe(target) {
        if (busy) return status({ state: "translating", lang: from, usable: true });
        let lang = translated ? from : await pageLanguage();
        const other = lang !== null && comparable(lang) !== comparable(target);
        if ("Translator" in w && !translated && other && await inTargetAlready(lang, target)) lang = target;
        let usable = before.size > 0;
        if (!usable && lang !== null && comparable(lang) !== comparable(target) && toTranslate(lang, target, 1).length > 0) {
          usable = typeof await usablePair(languageOf(lang), target) !== "string";
        }
        status({ state: before.size ? "translated" : "idle", lang, usable });
      }
      function revert() {
        if (busy) return;
        putAllBack();
        const lang = from ?? detected?.lang ?? null;
        unmark();
        translated = false;
        from = null;
        status({ state: "reverted", lang });
      }
      async function translate(target, withHost) {
        if (busy) return;
        busy = true;
        try {
          const lang = translated ? from : await pageLanguage();
          const source = languageOf(lang);
          if (!source || comparable(source) === comparable(target)) return status({ state: "error", error: "no-source-lang" });
          if (!translated) from = lang;
          let engine;
          if (withHost) {
            hostDone = false;
            engine = hostEngine;
          } else {
            const made = await browserEngine(source, target, lang);
            if (typeof made === "string") {
              if (!translated) from = null;
              return status({ state: "error", error: made });
            }
            engine = made;
          }
          translated = true;
          const nodes = toTranslate(lang, target);
          const firstPass = before.size === 0;
          editWatch.observe(document, { subtree: true, attributeFilter: ["contenteditable"] });
          status({ state: "translating", lang, progress: { done: 0, total: nodes.length } });
          const written = [];
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            const showing = node.data;
            const own = ownWords(node);
            before.set(node, own);
            const text = await within(engine.translate(own), TEXT_MS);
            if (typeof text === "string" && text !== "timeout" && squash(text) && !beingEdited(node) && node.data === showing) {
              node.data = text;
              ours.set(node, text);
              written.push(node);
            }
            const done = i + 1;
            if (done % 4 === 0 || done === nodes.length) status({ state: "translating", lang, progress: { done, total: nodes.length } });
          }
          if (!written.some((node) => node.isConnected)) {
            if (firstPass) {
              putAllBack();
              attrsBefore.lang.clear();
              attrsBefore.dir.clear();
              translated = false;
              from = null;
            }
            return status({ state: "error", error: "no-output" });
          }
          markAs(target, written);
          status({ state: "translated", lang: target });
        } catch (error) {
          putAllBack();
          unmark();
          translated = false;
          from = null;
          status({ state: "error", error: error instanceof Error ? error.name : "unknown" });
        } finally {
          busy = false;
        }
      }
      return (command) => {
        if (command.action === "reply") {
          const reply = command.reply;
          if (reply && typeof reply.id === "number") replies.get(reply.id)?.(reply);
          return;
        }
        const target = typeof command.target === "string" && command.target.length <= 35 && TAG.test(command.target) ? command.target : "en";
        if (command.action === "probe") void probe(target);
        else if (command.action === "revert") revert();
        else if (command.action === "translate") void translate(target, command.engineHost === true);
      };
    });
  })();
})();
