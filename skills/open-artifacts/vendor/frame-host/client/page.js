"use strict";
(() => {
  // packages/runtime/src/scroll-room.ts
  var ROUNDING_PX = 1;
  function boxAround({ assignedSlot, parentElement, parentNode }) {
    if (assignedSlot || parentElement) return assignedSlot ?? parentElement;
    return parentNode instanceof ShadowRoot ? parentNode.host : null;
  }
  function windowStyledBy() {
    const root = document.documentElement;
    return document.body && getComputedStyle(root).overflow === "visible" ? document.body : root;
  }
  function beginsAtEnd(box, sideways) {
    const position = sideways ? box.scrollLeft : box.scrollTop;
    if (position !== 0) return position < 0;
    const isWindow = box === document.scrollingElement;
    const { direction, writingMode, display, flexDirection } = getComputedStyle(isWindow ? document.body ?? box : box);
    const vertical = /^(?:vertical|sideways)/.test(writingMode);
    const text = sideways !== vertical ? direction === "rtl" !== (writingMode === "sideways-lr") : sideways && writingMode !== "vertical-lr" && writingMode !== "sideways-lr";
    const main = /flex/.test(display) && !isWindow ? flexDirection : "";
    const reversed = main === (sideways !== vertical ? "row-reverse" : "column-reverse");
    return reversed !== text;
  }
  function scrollRoom(box, sideways) {
    const styledBy = windowStyledBy();
    const isWindow = box === document.scrollingElement;
    const { overflowX, overflowY } = getComputedStyle(isWindow ? styledBy : box);
    const overflow = sideways ? overflowX : overflowY;
    if (isWindow ? overflow === "hidden" || overflow === "clip" : box === styledBy || overflow !== "auto" && overflow !== "scroll") return null;
    const whole = sideways ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
    const moved = Math.abs(sideways ? box.scrollLeft : box.scrollTop);
    return beginsAtEnd(box, sideways) ? { toStart: whole - moved, toEnd: moved } : { toStart: moved, toEnd: whole - moved };
  }
  function scrollsAny(boxes, sideways, by) {
    if (by === 0) return false;
    for (const box of boxes) {
      const room = scrollRoom(box, sideways);
      if (room && (by < 0 ? room.toStart : room.toEnd) > ROUNDING_PX) return true;
    }
    return false;
  }
  function* outward(element) {
    for (let at = element; at; at = boxAround(at)) yield at;
  }

  // packages/runtime/src/unused-keys.ts
  var FIELD = "input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=reset],[type=image]),textarea,select";
  var CLOSES = ["dialog:modal", "[popover]:not([popover=manual]):popover-open"];
  var EVERY_CHANGE = { subtree: true, childList: true, attributes: true, characterData: true };
  var SPACE_AFTER_TYPING_MS = 2e3;
  var SCROLLS = {
    ArrowLeft: { sideways: true, by: -1 },
    ArrowRight: { sideways: true, by: 1 },
    ArrowUp: { sideways: false, by: -1 },
    ArrowDown: { sideways: false, by: 1 },
    PageUp: { sideways: false, by: -1 },
    PageDown: { sideways: false, by: 1 },
    " ": { sideways: false, by: 1 }
  };
  var withRoles = (elements, roles) => [elements, ...roles.split(" ").map((role) => `[role=${role}]`)].join();
  var ANSWERS_ALL = withRoles("audio,video,input[type=range]", "application combobox grid listbox menu menubar slider spinbutton textbox tree treegrid");
  var ANSWERS_SPACE = withRoles("a[href],button,input,summary", "button checkbox link radio switch tab");
  var ANSWERS_ARROWS = withRoles("input[type=radio]", "radio tab");
  function isPlainPress(event) {
    if (!event.isTrusted || event.repeat || event.isComposing || event.keyCode === 229) return false;
    return !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey);
  }
  function closesSomething(roots) {
    if (document.fullscreenElement || document.pointerLockElement) return true;
    return CLOSES.some((selector) => {
      try {
        return roots.some((root) => root.querySelector(selector) !== null);
      } catch {
        return false;
      }
    });
  }
  function typesIn(target) {
    if (document.designMode === "on") return true;
    return target instanceof Element && (target.closest(FIELD) !== null || target instanceof HTMLElement && target.isContentEditable);
  }
  function keepsKeysToItself(target) {
    if ("editContext" in target && target.editContext) return true;
    if (target.shadowRoot) return false;
    return target.localName.includes("-") || target instanceof HTMLElement && target.tabIndex < 0 && !target.matches("html,body,[tabindex]");
  }
  function answers(path, key) {
    const more = key === " " ? ANSWERS_SPACE : key.startsWith("Arrow") ? ANSWERS_ARROWS : null;
    return path.some((at) => at.matches(ANSWERS_ALL) || more !== null && at.matches(more));
  }
  function focusedElement() {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  }
  var countsAsUse = ({ attributeName, target }) => attributeName === null || !attributeName.includes("focus") && target !== document.documentElement && target !== document.body;
  function watchUnusedKeys(unused) {
    let typedAt = -Infinity;
    let pressed;
    let focus = null;
    let changes;
    let trapped = null;
    let pointed;
    const drop = () => {
      changes?.disconnect();
      pressed = void 0;
    };
    const settle = (event) => {
      queueMicrotask(() => {
        if (event !== pressed) return;
        const used = changes?.takeRecords().some(countsAsUse) === true;
        drop();
        if (used || event.defaultPrevented || focus !== focusedElement()) return;
        const key = keyOf(event);
        if (key) unused.key(key);
        else unused.escape();
      });
    };
    const noteTab = (event) => {
      const held = focusedElement();
      setTimeout(() => {
        if (event.defaultPrevented && held === focusedElement()) trapped = held;
      });
    };
    const mayBeUsed = (event, key, path, roots) => {
      const target = path[0];
      if (!(target instanceof Element)) return true;
      if (key === null && trapped !== null && trapped === focusedElement()) return closesSomething(roots);
      if (typesIn(target) || keepsKeysToItself(target) || document.fullscreenElement) return true;
      if (key === null) return closesSomething(roots);
      if (key === " " && event.timeStamp - typedAt < SPACE_AFTER_TYPING_MS) return true;
      if (answers(path.filter((at) => at instanceof Element), key)) return true;
      const from = target === document.body && pointed?.isConnected ? pointed : target;
      return scrollsAny(outward(from), SCROLLS[key].sideways, SCROLLS[key].by);
    };
    window.addEventListener("pointerdown", (event) => {
      const [target] = event.composedPath();
      pointed = target instanceof Element ? target : void 0;
    }, true);
    window.addEventListener("focusout", () => trapped = null, true);
    window.addEventListener(
      "keydown",
      (event) => {
        if (/^\S$/u.test(event.key)) typedAt = event.timeStamp;
        if (event.key === "Tab") noteTab(event);
        const key = keyOf(event);
        if ((key ? !unused.wanted() : event.key !== "Escape") || !isPlainPress(event)) return;
        drop();
        const path = event.composedPath();
        const roots = [document, ...path.filter((at) => at instanceof ShadowRoot)];
        if (mayBeUsed(event, key, path, roots)) return;
        pressed = event;
        focus = focusedElement();
        changes = new MutationObserver((records) => {
          if (records.some(countsAsUse)) drop();
        });
        for (const root of roots) changes.observe(root, EVERY_CHANGE);
        window.removeEventListener("keydown", settle);
        window.addEventListener("keydown", settle);
      },
      true
    );
  }
  function keyOf(event) {
    return Object.hasOwn(SCROLLS, event.key) ? event.key : null;
  }

  // packages/server-sdk/src/frame/client/letter-key.ts
  var LAST_LATIN_LETTER = 591;
  var typesLetter = (ev, letter) => ev.key.toLowerCase() === letter.toLowerCase() || ev.keyCode === letter.toUpperCase().charCodeAt(0) && ev.key.charCodeAt(0) > LAST_LATIN_LETTER;

  // packages/server-sdk/src/frame/client/page/frame.ts
  var boot = window.__OPEN_ARTIFACTS_FRAME || {};
  var SHELL = boot.shellOrigin || "";
  var parentWin = window.parent;
  var framed = !!SHELL && !!parentWin && parentWin !== window;
  var nested = (() => {
    try {
      return window.frameElement !== null;
    } catch {
      return true;
    }
  })();
  var isRecord = (value) => value !== null && typeof value === "object";
  function post(msg) {
    if (!framed || nested) return;
    try {
      parentWin.postMessage(msg, SHELL);
    } catch {
    }
  }
  var fromShell = /* @__PURE__ */ new Map();
  function listenToShell() {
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
  }
  var session = (() => {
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
  var nextFrame = typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(() => fn()) : (fn) => setTimeout(fn, 16);
  var loaded = document.readyState === "complete" ? Promise.resolve() : new Promise((done) => addEventListener("load", () => done(), { once: true }));
  var parsed = document.readyState !== "loading" ? Promise.resolve() : new Promise((done) => document.addEventListener("DOMContentLoaded", () => done(), { once: true }));
  var inFront = new Promise((done) => void fromShell.set("__frame_in_front", () => done()));
  var pagePath = (() => {
    const m = /^\/_f\/[^/]{1,128}\/(.*)$/.exec(location.pathname);
    return withoutIndex(m ? m[1] : location.pathname);
  })();
  function withoutIndex(path) {
    return path.replace(/(^|\/)index\.html$/, "$1");
  }
  var named = (() => {
    try {
      const value = JSON.parse(window.name);
      return isRecord(value) ? value : {};
    } catch {
      return {};
    }
  })();
  var openedPath = typeof named.path === "string" ? withoutIndex(named.path.replace(/\?.*$/s, "")) : "";
  var tab = typeof named.tab === "string" && /^[0-9a-z]{1,32}$/.test(named.tab) ? named.tab : null;
  var hasFragment = () => {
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
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // packages/server-sdk/src/frame/client/page/into-view.ts
  var GAP = 16;
  var SAMPLE = 8;
  var isWindowBox = (el) => el === document.body || el === document.documentElement;
  var overflows = (el) => el.scrollHeight > el.clientHeight + 2;
  var isScroller = (el) => !isWindowBox(el) && overflows(el) && ["auto", "scroll"].includes(getComputedStyle(el).overflowY);
  function* around(el) {
    for (let up = el.parentElement; up; up = up.parentElement) yield up;
  }
  function canBeSeen(el) {
    if (!el.getClientRects().length || el.checkVisibility?.({ visibilityProperty: true }) === false) return false;
    for (const box of around(el)) {
      const { overflowX, overflowY } = getComputedStyle(box);
      const cuts = (overflow) => overflow === "hidden" || overflow === "clip";
      if (cuts(overflowY) && overflows(box)) return false;
      if (cuts(overflowX) && !isWindowBox(box) && box.scrollWidth > box.clientWidth + 2) return false;
    }
    return true;
  }
  function staysPut(el) {
    for (const at of [el, ...around(el)]) {
      if (at !== el && isScroller(at)) return false;
      if (["fixed", "sticky"].includes(getComputedStyle(at).position)) return true;
    }
    return false;
  }
  function headersEnd(el, from, limit) {
    const box = el.getBoundingClientRect();
    const x = (Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2;
    let end = from;
    for (let y = from + 1; y < Math.min(end + 5 * SAMPLE, limit); y += SAMPLE) {
      for (const over of document.elementsFromPoint(x, y)) {
        if (over === el || el.contains(over) || over.contains(el)) break;
        const bar = [over, ...around(over)].find((at) => ["fixed", "sticky"].includes(getComputedStyle(at).position));
        if (!bar || bar.contains(el)) continue;
        const { bottom } = bar.getBoundingClientRect();
        const later = getComputedStyle(bar).position === "sticky" && !!(el.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING);
        if (!later && bottom <= limit) end = Math.max(end, bottom);
      }
    }
    return end;
  }
  function screenOf(box) {
    if (isWindowBox(box)) return { top: 0, bottom: innerHeight };
    const top = box.getBoundingClientRect().top + box.clientTop;
    return { top: Math.max(0, top), bottom: Math.min(innerHeight, top + box.clientHeight) };
  }
  function isWellPlaced(el) {
    let { top, bottom } = { top: 0, bottom: innerHeight };
    for (const box of around(el)) {
      if (!isScroller(box)) continue;
      const screen2 = screenOf(box);
      [top, bottom] = [Math.max(top, screen2.top), Math.min(bottom, screen2.bottom)];
    }
    const room = bottom - top;
    const rect = el.getBoundingClientRect();
    const start2 = headersEnd(el, Math.max(top, rect.top), bottom);
    if (start2 > Math.max(top, rect.top) + 1) return false;
    if (rect.height > room) return rect.top >= top - 1 && rect.top <= top + room / 4;
    return rect.top >= top && rect.bottom <= bottom && !(/^H[1-6]$/.test(el.tagName) && rect.top > top + room / 2);
  }
  function bringIntoView(el, { instant = false } = {}) {
    if (staysPut(el) || isWellPlaced(el)) return false;
    const page = document.scrollingElement ?? document.documentElement;
    const boxes = [...[...around(el)].filter(isScroller), page];
    const before = boxes.map((box) => box.scrollTop);
    for (const box of boxes) {
      const { top, bottom } = screenOf(box);
      const { height } = el.getBoundingClientRect();
      const place2 = (from) => {
        const room = bottom - from;
        const start2 = height > room / 2 ? Math.min(GAP, Math.max(0, room - height)) : (room - height) / 2;
        box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - from - start2, behavior: "instant" });
      };
      place2(top);
      const clear = headersEnd(el, top, bottom);
      if (clear > top) place2(clear);
    }
    const after = boxes.map((box) => box.scrollTop);
    if (after.every((top, i) => Math.abs(top - before[i]) < 1)) return false;
    if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    boxes.forEach((box, i) => box.scrollTo({ top: before[i], behavior: "instant" }));
    boxes.forEach((box, i) => box.scrollTo({ top: after[i], behavior: "smooth" }));
    return true;
  }

  // packages/server-sdk/src/frame/client/page/reveal.ts
  var TABS = ["[role=tab]", "button.tab", "button[data-tab]"].join();
  var SWITCHES = [TABS, "nav > button", "[role=tablist] > button"].join();
  var commenting = false;
  function setCommenting(on) {
    commenting = on;
  }
  function sized() {
    if (innerHeight > 0 && innerWidth > 0) return Promise.resolve();
    return new Promise((done) => addEventListener("resize", () => done(sized()), { once: true }));
  }
  var closedDetails = "details:not([open])";
  function onShow(el) {
    if (el.getClientRects().length === 0) return false;
    for (let box = el.closest(closedDetails); box; box = box.parentElement?.closest(closedDetails) ?? null) {
      if (!inSummaryOf(box, el)) return false;
    }
    return true;
  }
  var inSummaryOf = (details, el) => details.querySelector(":scope > summary")?.contains(el) === true;
  var isTab = (el) => el.matches(TABS) || el.localName === "button" && el.parentElement?.getAttribute("role") === "tablist";
  function isOn(control) {
    if (["aria-selected", "aria-expanded", "aria-pressed"].some((name) => control.getAttribute(name) === "true")) return true;
    const current = control.getAttribute("aria-current");
    return current !== null && current !== "false" || control.getAttribute("data-state") === "active" || control.classList.contains("active");
  }
  function pressable(control) {
    if (commenting || !(control instanceof HTMLElement) || control.localName === "input") return false;
    if (control.matches(":disabled,[aria-disabled=true],[commandfor],[popovertarget]") || control.closest("label,[inert]")) return false;
    if (control.parentElement?.closest("button")) return false;
    const link = control.closest("a[href]");
    if (link && !link.getAttribute("href")?.startsWith("#")) return false;
    return !(control instanceof HTMLButtonElement) || control.type === "button" || control.form === null;
  }
  function press(control) {
    if (control.getAttribute("role") === "tab") {
      for (const type of ["mousedown", "mouseup"]) control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    control.click();
  }
  function byIds(ids) {
    return (ids ?? "").split(/\s+/).flatMap((id) => id && document.getElementById(id) || []);
  }
  function buttonNaming(panel) {
    for (const button of document.querySelectorAll(SWITCHES)) {
      const key = Object.keys(button.dataset).find((name) => button.dataset[name] === panel.id);
      const bar = button.closest("nav,[role=tablist]") ?? button.parentElement;
      if (key === void 0 || !bar || !pressable(button)) continue;
      const row = [...bar.querySelectorAll(SWITCHES)].filter((other) => other.dataset[key] !== void 0);
      if (new Set(row.map((other) => other.dataset[key])).size !== row.length) continue;
      const siblings = [...panel.parentElement?.children ?? []].filter((other) => other !== panel && other.localName === panel.localName && other.id !== "");
      if (siblings.some((other) => other.contains(bar))) continue;
      if (row.some((other) => (isOn(other) || other.classList.contains("on")) && siblings.some((sibling) => sibling.id === other.dataset[key]))) return button;
    }
    return null;
  }
  function controlOf(panel) {
    if (panel.getAttribute("role") === "tabpanel") {
      const tab3 = byIds(panel.getAttribute("aria-labelledby")).find((el) => isTab(el));
      if (pressable(tab3)) return tab3;
    }
    if (!panel.id) return null;
    const id = CSS.escape(panel.id);
    const folds = (el) => el.localName === "button" && el.hasAttribute("aria-expanded") && !el.hasAttribute("aria-haspopup");
    const shows = [...document.querySelectorAll(`[aria-controls~="${id}"]`)].filter((el) => isTab(el) || folds(el));
    return [...shows, ...document.querySelectorAll(`button[data-tab="${id}"]`), buttonNaming(panel)].find((el) => pressable(el)) ?? null;
  }
  function reveal(el) {
    const steps = [];
    let link = null;
    for (let box = el; box && box !== document.documentElement; box = box.parentElement) {
      if (box instanceof HTMLDetailsElement) {
        const details = box;
        if (!details.open && !inSummaryOf(details, el)) steps.unshift(() => details.open = true);
        continue;
      }
      if (box.getClientRects().length > 0) continue;
      const control = controlOf(box);
      if (control) {
        if (!isOn(control)) steps.unshift(() => press(control));
        continue;
      }
      if (!link && box.id && !commenting && document.querySelector(`a[href="#${CSS.escape(box.id)}"]`)) link = new URL(`#${encodeURIComponent(box.id)}`, location.href);
    }
    const to = link;
    if (!steps.length && to && to.hash !== location.hash) steps.push(() => location.replace(to.href));
    if (isTab(el) && onShow(el) && pressable(el) && !isOn(el)) steps.push(() => press(el));
    for (const step of steps) step();
    return steps.length > 0;
  }
  function whenShown(find3, then) {
    const waits = [300, 200];
    const look = () => {
      const el = find3();
      if (onShow(el)) return then(el);
      const wait2 = waits.shift();
      if (wait2 === void 0) then(null);
      else setTimeout(look, wait2);
    };
    look();
  }
  function bringToTop(el) {
    el.scrollIntoView({ block: "start", behavior: "instant" });
    const { top, left, width } = el.getBoundingClientRect();
    if (top <= -1 || top >= innerHeight) return;
    let over = document.elementFromPoint(Math.min(Math.max(left + width / 2, 0), innerWidth - 1), top + 1);
    while (over && !/^(fixed|sticky)$/.test(getComputedStyle(over).position)) over = over.parentElement;
    if (over && !over.contains(el) && !el.contains(over)) scrollBy({ top: top - over.getBoundingClientRect().bottom, behavior: "instant" });
  }

  // packages/server-sdk/src/frame/client/page/parts.ts
  var MAX_ENTRIES = 100;
  var MAX_PARTS = 2e3;
  var SWITCH_MS = 500;
  var HEADINGS = ["[role=heading]", ...[1, 2, 3, 4, 5, 6].map((level) => `h${level}`)].join();
  var SECTIONS = ["article", "aside", "div", "figure", "footer", "form", "section", "table"].map((name) => `${name}[id]`).join();
  var every = (selector) => [...document.querySelectorAll(selector)];
  var wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  function labelOf(el) {
    const text = (onShow(el) ? el.innerText : el.textContent ?? "").trim();
    const count = isTab(el) ? el.lastElementChild?.textContent ?? "" : "";
    return /^\d+$/.test(count) && text.endsWith(count) ? `${text.slice(0, -count.length)} ${count}` : text;
  }
  var ownText = (el) => [...el.childNodes].map((node) => node instanceof Text ? node.data : " ").join("");
  var CURRENT = ["nav .active", "nav .on", 'nav [aria-current=""]', "[aria-current=true]", "[aria-current=page]"].join();
  var entryIn = (el) => el.localName === "li" && el.firstElementChild || el;
  var leadsTo = (el) => [...el.attributes].filter(({ name }) => el.localName === "a" ? name === "href" : name.startsWith("data-")).map(({ name, value }) => [name, value]);
  var sameLead = (a, b) => String(leadsTo(a)) === String(leadsTo(b));
  function placeOf(entry) {
    for (const [, value] of leadsTo(entry)) {
      const place2 = document.getElementById(value.replace(/^#/, ""));
      if (place2) return place2;
    }
    return null;
  }
  function listAround(current) {
    const item = current.parentElement?.localName === "li" ? current.parentElement : current;
    const names = (el) => String(leadsTo(el).map(([name]) => name));
    const list = [...item.parentElement?.children ?? []].slice(0, MAX_ENTRIES).map(entryIn);
    return list.filter((el) => {
      const alike = names(el) !== "" && names(el) === names(current) && [...el.classList].every((name) => current.classList.contains(name));
      return alike && list.every((other) => other === el || !sameLead(other, el));
    });
  }
  var isCurrent = (entry) => every(CURRENT).some((el) => sameLead(entryIn(el), entry));
  function navigation() {
    const switches = (el) => pressable(el) && !isTab(el) && (el.localName === "button" ? !el.hasAttribute("aria-pressed") : el.localName === "a" && /^#./.test(el.getAttribute("href") ?? ""));
    const entries = /* @__PURE__ */ new Set([...every(CURRENT).map(entryIn).flatMap(listAround), ...every("nav a")]);
    return [...entries].filter(switches).slice(0, MAX_ENTRIES).filter((el) => {
      if (!onShow(el)) return false;
      const place2 = placeOf(el);
      return !place2 || el.localName !== "a" && !onShow(place2) || isCurrent(el);
    });
  }
  function headingNamed(name) {
    let found = null;
    let fewest = Infinity;
    for (const heading of every(HEADINGS)) {
      const words = wordsOf(labelOf(heading));
      if (words.length >= fewest || !onShow(heading) || !name.every((word) => words.includes(word))) continue;
      found = heading;
      fewest = words.length;
    }
    return found;
  }
  function follow(entry, name, wanted) {
    const arrive = (switched) => {
      const place2 = placeOf(entry);
      const to = place2 && onShow(place2) ? place2 : switched ? null : headingNamed(name);
      if (to && wanted()) bringIntoView(to, { instant: true });
    };
    if (isCurrent(entry)) return arrive(false);
    if (entry.localName === "a") location.replace(new URL(entry.getAttribute("href") ?? "", location.href).href);
    else press(entry);
    setTimeout(() => arrive(isCurrent(entry)), SWITCH_MS);
  }
  function still(element) {
    if (element.isConnected) return element;
    return (element.id ? document.getElementById(element.id) : every(element.localName).find((el) => el.textContent === element.textContent)) ?? element;
  }
  function open(element, wanted) {
    reveal(element);
    whenShown(
      () => still(element),
      (el) => {
        if (el && wanted() && (el.getAttribute("aria-selected") !== "false" || isOn(el))) bringIntoView(el, { instant: true });
      }
    );
  }
  function parts() {
    const entries = navigation().map((element) => {
      const label = wordsOf(labelOf(element));
      return { element, names: [label, wordsOf(ownText(element))], show: (wanted) => follow(element, label, wanted) };
    });
    const labelled = (element) => {
      const heading = wordsOf(labelOf(element));
      return { element, names: [heading, wordsOf(element.id)], heading, show: (wanted) => open(element, wanted) };
    };
    const tabs = every("button,[role=tab]").filter((el) => isTab(el) && pressable(el));
    const rest = [
      ...tabs.filter((tab3) => tab3.hasAttribute("aria-controls")).map(labelled),
      ...every(HEADINGS).map(labelled),
      ...every(SECTIONS).map((element) => ({ element, names: [wordsOf(element.id)], show: (wanted) => open(element, wanted) })),
      ...tabs.filter((tab3) => !tab3.hasAttribute("aria-controls")).map(labelled)
    ];
    const showing = new Set(rest.filter(({ element }) => onShow(element)));
    return [...entries, ...showing, ...rest.filter((part) => !showing.has(part))].slice(0, MAX_PARTS);
  }
  function partNamed(name) {
    let found = null;
    for (const part of parts()) {
      if (part.names.some((words) => String(words) === String(name))) return part;
      if (!part.heading || !name.every((word) => part.heading?.includes(word))) continue;
      if (!found?.heading || part.heading.length < found.heading.length) found = part;
    }
    return found;
  }
  function showPart(name, wanted) {
    const words = wordsOf(name);
    const part = words.length ? partNamed(words) : null;
    if (part) {
      part.show(wanted);
      return true;
    }
    if (name !== "top") return false;
    for (const box of every("*")) if (box.scrollTop > 0) box.scrollTo({ top: 0, behavior: "instant" });
    return true;
  }

  // packages/server-sdk/src/frame/client/page/arrival.ts
  var LOOK_AFTER_MS = 250;
  var ANSWER_MS = 100;
  async function openFragmentTarget() {
    await sized();
    const target = fragmentTarget();
    if (!target || onShow(target) || !reveal(target)) return;
    whenShown(
      () => fragmentTarget() ?? target,
      (el) => el && bringToTop(el)
    );
  }
  var answered = null;
  function noteAnswer() {
    if (document.readyState !== "complete") return;
    const onDrawn = new MutationObserver(() => {
      answered = location.hash;
      onDrawn.disconnect();
    });
    onDrawn.observe(document, { childList: true, subtree: true });
    setTimeout(() => onDrawn.disconnect(), ANSWER_MS);
  }
  var latest = 0;
  async function arriveAt(fragment) {
    const turn = ++latest;
    const wanted = () => turn === latest;
    noteAnswer();
    await loaded;
    await sized();
    for (let looks = 0; looks < 2; looks++) {
      await new Promise((resolve) => setTimeout(resolve, LOOK_AFTER_MS));
      if (!wanted() || answered === location.hash || location.hash.slice(1) !== fragment || !hasFragment()) return;
      if (fragmentTarget()) return openFragmentTarget();
      if (document.getElementsByName(fragment).length > 0 || showPart(fragment, wanted)) return;
    }
  }
  function followFragment() {
    addEventListener("hashchange", () => setTimeout(() => void openFragmentTarget(), 0));
    void loaded.then(() => setTimeout(() => void openFragmentTarget(), 0));
  }

  // packages/protocol/src/card-input.ts
  var TAKES_NOTHING = { keys: false, wheel: false, zoom: false, drag: false };
  var fieldsOf = (value) => value !== null && typeof value === "object" ? { ...value } : {};
  function cardTakesOf(value) {
    const { keys, wheel, zoom, drag } = fieldsOf(value);
    return { keys: keys === true, wheel: wheel === true, zoom: zoom === true, drag: drag === true };
  }

  // packages/runtime/src/unused-gestures.ts
  var ONE_TURN_MS = 200;
  var LINE_PX = 16;
  var DRIFT_PX = 4;
  var DRAG_PX = 4;
  function afterThePage(type, signal, hear) {
    const toTheEnd = () => {
      removeEventListener(type, hear);
      addEventListener(type, hear, { passive: false, signal });
    };
    addEventListener(type, toTheEnd, { capture: true, passive: true, signal });
    toTheEnd();
  }
  var boxesOf = (event) => event.composedPath().filter((at) => at instanceof Element);
  var place = (event) => ({ x: event.clientX / innerWidth, y: event.clientY / innerHeight });
  var onScreen = (event) => ({ screenX: event.screenX, screenY: event.screenY });
  var readTurns = /* @__PURE__ */ new WeakSet();
  var noticesReads = false;
  function noticeReads() {
    if (noticesReads) return;
    noticesReads = true;
    for (const name of ["deltaX", "deltaY", "wheelDelta", "wheelDeltaY"]) {
      const had = Object.getOwnPropertyDescriptor(WheelEvent.prototype, name);
      const read = had?.get;
      if (!read) continue;
      Object.defineProperty(WheelEvent.prototype, name, {
        ...had,
        get() {
          readTurns.add(this);
          return Reflect.apply(read, this, []);
        }
      });
    }
  }
  function wayOf(event) {
    return event.shiftKey && event.deltaX === 0 ? { x: event.deltaY, y: 0 } : { x: event.deltaX, y: event.deltaY };
  }
  function scrollsBy(event, way) {
    const boxes = boxesOf(event);
    if (scrollsAny(boxes, true, way.x) || scrollsAny(boxes, false, way.y)) return true;
    const drifts = way.y === 0 && !event.shiftKey && Math.abs(way.x) < DRIFT_PX;
    return drifts && (scrollsAny(boxes, false, -1) || scrollsAny(boxes, false, 1));
  }
  function passWheel(takes, pass, readsCount, signal) {
    let last = -Infinity;
    let pagesTurn = false;
    if (readsCount && takes.wheel) noticeReads();
    afterThePage("wheel", signal, (event) => {
      const taken = event.defaultPrevented || readTurns.has(event);
      if (!event.isTrusted || document.fullscreenElement) return;
      const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? innerHeight : 1;
      if (event.ctrlKey || event.metaKey) {
        if (!takes.zoom || event.defaultPrevented || !event.cancelable) return;
        event.preventDefault();
        pass({ kind: "zoom", ...place(event), dy: event.deltaY * unit });
        return;
      }
      const way = wayOf(event);
      if (!takes.wheel || way.x === 0 && way.y === 0) return;
      if (event.timeStamp - last > ONE_TURN_MS) pagesTurn = taken || !event.cancelable || scrollsBy(event, way);
      last = event.timeStamp;
      if (pagesTurn || taken) return;
      event.preventDefault();
      pass({ kind: "wheel", ...place(event), dx: way.x * unit, dy: way.y * unit });
    });
  }
  var TAKES_PRESSES = [
    "a[href]",
    "audio",
    "button",
    "canvas",
    "input",
    "label",
    "select",
    "summary",
    "textarea",
    "video[controls]",
    "[draggable=true]",
    ...["application", "button", "grid", "scrollbar", "separator", "slider", "textbox"].map((role) => `[role=${role}]`)
  ].join();
  var IDLE_CURSORS = /* @__PURE__ */ new Set(["auto", "default", "pointer", "text"]);
  function onWords({ clientX: x, clientY: y }) {
    const from = document;
    const text = from.caretPositionFromPoint?.(x, y)?.offsetNode ?? document.caretRangeFromPoint?.(x, y)?.startContainer;
    const around2 = text instanceof Text ? text.parentElement : null;
    if (!text || !around2) return false;
    const style = getComputedStyle(around2);
    if ((style.userSelect || style.getPropertyValue("-webkit-user-select")) === "none") return false;
    const words = document.createRange();
    words.selectNodeContents(text);
    return [...words.getClientRects()].some((line) => x >= line.left && x <= line.right && y >= line.top && y <= line.bottom);
  }
  function onScrollBar(event, target) {
    if (event.clientX >= document.documentElement.clientWidth) return true;
    return target.clientWidth > 0 && (event.offsetX >= target.clientWidth || event.offsetY >= target.clientHeight);
  }
  function onNothing(event) {
    if (!event.isTrusted || event.pointerType !== "mouse" || event.button !== 0 || event.defaultPrevented || document.fullscreenElement) return false;
    const boxes = boxesOf(event);
    const [target] = boxes;
    if (!target || target !== event.composedPath()[0] || target instanceof HTMLElement && target.isContentEditable) return false;
    if (!IDLE_CURSORS.has(getComputedStyle(target).cursor) || onScrollBar(event, target)) return false;
    return !boxes.some((at) => at.matches(TAKES_PRESSES)) && !onWords(event);
  }
  function passDrags(pass, signal) {
    let press2 = null;
    let dragging = false;
    let clickIsOurs = false;
    const inPage = { mousedown: false, mousemove: false };
    const first = (type, hear) => addEventListener(type, hear, { capture: true, signal });
    const end = (kind, at) => {
      if (!press2) return;
      if (dragging) pass({ kind, ...onScreen(at) });
      dragging = false;
      press2 = null;
      setTimeout(() => clickIsOurs = clickIsOurs && dragging);
    };
    first("pointerdown", () => {
      press2 = null;
      dragging = clickIsOurs = false;
    });
    afterThePage("pointerdown", signal, (event) => press2 = onNothing(event) ? event : null);
    for (const type of ["mousedown", "mousemove"]) {
      first(type, () => inPage[type] = true);
      afterThePage(type, signal, (event) => inPage[type] = event.defaultPrevented);
    }
    first("gotpointercapture", () => {
      if (!dragging) press2 = null;
    });
    first("dragstart", (event) => {
      if (press2) event.preventDefault();
    });
    first("selectstart", (event) => {
      if (dragging) event.preventDefault();
    });
    afterThePage("pointermove", signal, (event) => {
      if (event.defaultPrevented && !dragging) press2 = null;
    });
    afterThePage("mousemove", signal, (event) => {
      if (dragging || !press2 || !event.isTrusted || inPage.mousedown || inPage.mousemove) return;
      if (Math.hypot(event.screenX - press2.screenX, event.screenY - press2.screenY) < DRAG_PX) return;
      dragging = clickIsOurs = true;
      document.documentElement.setPointerCapture(press2.pointerId);
      getSelection()?.removeAllRanges();
      pass({ kind: "drag-start", ...place(press2), ...onScreen(press2) });
      pass({ kind: "drag-move", ...onScreen(event) });
    });
    first("pointermove", (event) => {
      if (!event.isTrusted || !press2) return;
      if ((event.buttons & 1) === 0) end("drag-end", event);
      else if (dragging) pass({ kind: "drag-move", ...onScreen(event) });
    });
    first("pointerup", (event) => end("drag-end", event));
    first("pointercancel", (event) => end("drag-cancel", event));
    first("click", (event) => {
      if (!clickIsOurs) return;
      clickIsOurs = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    });
    signal.addEventListener("abort", () => press2 && end("drag-cancel", press2));
  }
  function unusedGestures(pass, readsCount) {
    let listening = null;
    let taken = "";
    return {
      take(takes) {
        const next = [takes.wheel, takes.zoom, takes.drag].join();
        if (next === taken) return;
        taken = next;
        listening?.abort();
        listening = null;
        if (!takes.wheel && !takes.zoom && !takes.drag) return;
        listening = new AbortController();
        if (takes.wheel || takes.zoom) passWheel(takes, pass, readsCount, listening.signal);
        if (takes.drag) passDrags(pass, listening.signal);
      }
    };
  }

  // packages/server-sdk/src/frame/client/page/card-input.ts
  function passUnusedInput(leave) {
    let takes = TAKES_NOTHING;
    watchUnusedKeys({
      escape: leave,
      key: (key) => post({ __frame_card_key: key }),
      wanted: () => takes.keys
    });
    const gestures = unusedGestures((gesture) => post({ __frame_card_gesture: gesture }), true);
    fromShell.set("__frame_card_takes", (message) => {
      takes = cardTakesOf(message.__frame_card_takes);
      gestures.take(takes);
    });
    post({ __frame_card_hello: true });
  }

  // packages/server-sdk/src/frame/client/page/decimal-region.ts
  var RENAMED = { Kyiv: "Kiev", Ho_Chi_Minh: "Saigon", Nuuk: "Godthab", Faroe: "Faeroe", "Argentina/": "" };
  function writesDecimalComma(locale) {
    return new Intl.NumberFormat(locale).formatToParts(1.5).some((part) => part.type === "decimal" && part.value === ",");
  }
  function regionCodes(languages) {
    const codes = /* @__PURE__ */ new Set();
    for (const language of languages) {
      try {
        const { region } = new Intl.Locale(language);
        if (region?.length === 2) codes.add(region);
      } catch {
      }
    }
    for (let i = 0; i < 26 * 26; i++) codes.add(String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26));
    return [...codes];
  }
  function zonesOf(region) {
    const locale = new Intl.Locale(`und-${region}`);
    return locale.getTimeZones?.() ?? locale.timeZones ?? [];
  }
  function numberLocale(region) {
    if (region === "PY") return "es-PY";
    const { language } = new Intl.Locale(`und-${region}`).maximize();
    return `${language}-${region}`;
  }
  function decimalCommaIn(zone, languages) {
    const names = [zone, Object.entries(RENAMED).reduce((name, [now2, before]) => name.replace(now2, before), zone)];
    const regions = regionCodes(languages);
    let next = 0;
    let answer = null;
    return (count) => {
      for (const end = next + count; answer === null && next < end; next++) {
        const region = regions[next];
        if (region === void 0) answer = false;
        else if (zonesOf(region).some((known) => names.includes(known))) answer = writesDecimalComma(numberLocale(region));
      }
      return answer;
    };
  }

  // packages/server-sdk/src/frame/client/page/decimal-point.ts
  var SCREEN_KEY_MS = 2;
  var REGIONS_A_STEP = 20;
  function decimalFieldOf(ev) {
    const at = ev.composedPath()[0];
    if (!(at instanceof HTMLInputElement) || at.type !== "number" || at.inputMode === "numeric") return null;
    return at.step !== "" && Number.isInteger(Number(at.step)) ? null : at;
  }
  var searches = /* @__PURE__ */ new Map();
  function commaHere(count) {
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    let look = searches.get(timeZone);
    if (!look) searches.set(timeZone, look = decimalCommaIn(timeZone, navigator.languages));
    return look(count);
  }
  function lookAhead(needed) {
    const step = () => {
      if (commaHere(REGIONS_A_STEP) === null) setTimeout(step, 0);
    };
    const begin = (ev) => {
      if (!decimalFieldOf(ev)) return;
      removeEventListener("focusin", begin, true);
      removeEventListener("keydown", begin, true);
      setTimeout(() => needed() && step(), 0);
    };
    addEventListener("focusin", begin, true);
    addEventListener("keydown", begin, true);
  }
  function typeBehindPoint(field) {
    const next = (ev) => {
      for (const type of ["keydown", "pointerdown", "blur"]) field.removeEventListener(type, next);
      if (ev.type === "keydown") getSelection()?.modify("move", "forward", "lineboundary");
    };
    for (const type of ["keydown", "pointerdown", "blur"]) field.addEventListener(type, next);
  }
  function typePoint(field) {
    const { value } = field;
    document.execCommand("insertText", false, ".");
    if (field.value === value && /^-?\d+$/.test(value)) typeBehindPoint(field);
  }
  function onIPhone() {
    let comma = null;
    lookAhead(() => true);
    addEventListener("keydown", (ev) => comma = ev.key === "," && !ev.repeat ? { target: ev.target, at: ev.timeStamp, lost: false } : null, true);
    addEventListener("beforeinput", (ev) => {
      if (comma) comma.lost = ev.data === "";
    }, true);
    addEventListener("keyup", (ev) => {
      if (!comma?.lost || ev.key !== "," || ev.target !== comma.target || ev.timeStamp - comma.at >= SCREEN_KEY_MS) return;
      const field = decimalFieldOf(ev);
      if (field?.inputMode === "decimal" && commaHere(Infinity)) typePoint(field);
    }, true);
  }
  function takesPoint(field) {
    const point = { data: ".", inputType: "insertText", bubbles: true, cancelable: true, composed: true };
    return field.dispatchEvent(new InputEvent("beforeinput", point)) && field.dispatchEvent(new InputEvent("textInput", point));
  }
  function onAndroid() {
    const differs = () => writesDecimalComma(navigator.language) && !writesDecimalComma();
    lookAhead(differs);
    let before = null;
    for (const type of ["beforeinput", "textInput"]) {
      addEventListener(type, (ev) => before = decimalFieldOf(ev)?.value ?? null, true);
      addEventListener(type, (ev) => {
        if (!("data" in ev) || ev.data !== "," || type === "beforeinput" && !ev.defaultPrevented) return;
        const field = decimalFieldOf(ev);
        if (!field?.matches(":focus") || field.value !== before || !differs() || !commaHere(Infinity) || !takesPoint(field)) return;
        ev.preventDefault();
        typePoint(field);
      });
    }
  }
  function dropsComma() {
    const { userAgent, language } = navigator;
    if (userAgent.includes("; wv)")) return true;
    return userAgent.includes("Android") && userAgent.includes(" Chrome/") && language.startsWith("es-") && language !== "es-CR";
  }
  function commaTypesPoint() {
    if (navigator.platform === "iPhone") onIPhone();
    else if (dropsComma()) onAndroid();
  }

  // packages/server-sdk/src/frame/client/page/drawn.ts
  var BLANK_MS = 1e3;
  var painted = () => new Promise((done) => {
    try {
      const watch3 = new PerformanceObserver((list) => {
        if (list.getEntriesByName("first-contentful-paint").length) done();
      });
      watch3.observe({ type: "paint", buffered: true });
    } catch {
    }
  });
  function tellWhenDrawn() {
    let told = false;
    const tell = () => {
      if (!told) post({ __frame_drawn: true });
      told = true;
    };
    const blank = new Promise((done) => void parsed.then(() => setTimeout(done, BLANK_MS)));
    void Promise.all([parsed, Promise.race([painted(), loaded, blank])]).then(() => {
      if (document.hidden) tell();
      else nextFrame(tell);
    });
  }

  // packages/server-sdk/src/frame/client/page/escape.ts
  var withModifier = (ev) => ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey;
  function passEscapeOn(answered2) {
    let spoken = null;
    addEventListener(
      "keydown",
      (ev) => {
        if (ev.key !== "Escape" || !ev.isTrusted) return;
        if (document.pointerLockElement) {
          document.exitPointerLock();
          ev.preventDefault();
          ev.stopImmediatePropagation();
          return;
        }
        spoken = ev.repeat || ev.isComposing || ev.keyCode === 229 || withModifier(ev) || answered2(ev) ? ev : null;
      },
      true
    );
    addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || ev === spoken || !ev.isTrusted) return;
      setTimeout(() => {
        if (!ev.defaultPrevented) post({ __frame_escape: true });
      }, 0);
    });
  }

  // packages/server-sdk/src/frame/client/page/focus-back.ts
  var SAME_MOVE_MS = 250;
  var ASKED_AHEAD_MS = 1e3;
  var nothingFocused = () => document.activeElement === null || document.activeElement === document.body;
  var holdsDocument = (el) => ["iframe", "object", "embed"].includes(el.localName);
  function focusQuietly(el) {
    try {
      el.focus({ preventScroll: true });
    } catch {
    }
  }
  function giveFocusBack(next) {
    let dropped = null;
    let pressing = false;
    let control = null;
    let askedAt = -Infinity;
    const forget = () => {
      dropped = control = null;
      askedAt = -Infinity;
    };
    const giveControl = () => {
      const el = control;
      if (!el?.isConnected || !nothingFocused()) return;
      forget();
      focusQuietly(el);
    };
    document.addEventListener("focusout", (ev) => {
      const el = ev.composedPath()[0];
      dropped = ev.relatedTarget === null && !pressing && el instanceof Element ? { el, at: ev.timeStamp } : null;
    }, true);
    document.addEventListener("focusin", forget, true);
    addEventListener("blur", (ev) => {
      const recent = dropped && ev.timeStamp - dropped.at <= SAME_MOVE_MS ? dropped.el : null;
      const el = nothingFocused() ? recent : document.activeElement;
      forget();
      if (!el || el === document.body || holdsDocument(el)) return;
      if (next.takesTyping(el)) next.wait(el);
      else control = el;
    });
    addEventListener("focus", () => {
      if (Date.now() - askedAt <= ASKED_AHEAD_MS) setTimeout(giveControl, 0);
    });
    addEventListener("pointerdown", (ev) => {
      if (!ev.isTrusted) return;
      pressing = true;
      control = null;
    }, true);
    for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => pressing = false, true);
    addEventListener("keydown", (ev) => {
      if (ev.isTrusted) control = null;
    }, true);
    fromShell.set("__frame_return_focus", () => {
      if (document.hasFocus()) giveControl();
      else askedAt = Date.now();
    });
    return forget;
  }

  // packages/server-sdk/src/frame/client/page/follow-changes.ts
  var KEY = "open-artifacts:follow";
  var FOLLOW_MS = 6e5;
  var DRAWN_MS = 700;
  var LOADED_MS = 3e3;
  var MAX_BLOCKS = 3e3;
  var BLOCKS = "p,h1,h2,h3,h4,h5,h6,tr,dt,dd,pre,figcaption,summary";
  var NOT_READ = "script,style,textarea";
  function blockOf(text) {
    const inside = text.parentElement;
    return !inside || inside.closest(NOT_READ) ? null : inside.closest(BLOCKS) ?? inside;
  }
  function textBlocks() {
    const wordsOf2 = /* @__PURE__ */ new Map();
    const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (all.nextNode()) {
      const words = all.currentNode.nodeValue?.match(/\S+/g);
      const el = words && blockOf(all.currentNode);
      if (!el) continue;
      const list = wordsOf2.get(el) ?? [];
      if (!list.length && wordsOf2.size === MAX_BLOCKS) return null;
      for (const word of words) list.push(word);
      wordsOf2.set(el, list);
    }
    return Array.from(wordsOf2, ([el, words]) => {
      const text = words.join(" ");
      return { el, text: hash(text), length: text.length };
    });
  }
  function largestChange(before, blocks, seen = canBeSeen) {
    const known = new Set(before);
    const changed = blocks.filter(({ text }) => !known.has(text));
    if (changed.length * 2 > blocks.length) return null;
    return changed.sort((a, b) => b.length - a.length).find(({ el }) => seen(el))?.el ?? null;
  }
  var version = () => location.pathname.split("/")[2] ?? "";
  function readFollowed() {
    const value = readStored(KEY);
    if (!isRecord(value) || typeof value.asked !== "string" || typeof value.at !== "number" || typeof value.version !== "string") return null;
    if (value.page !== pagePath || Date.now() - value.at > FOLLOW_MS) return null;
    const texts = Array.isArray(value.texts) ? value.texts.filter((text) => typeof text === "number") : null;
    return { asked: value.asked, at: value.at, page: pagePath, version: value.version, ...value.busy === true ? { busy: true } : {}, ...texts ? { texts } : {} };
  }
  function followChanges(known) {
    const last = readFollowed();
    let coming = last && last.version !== version() ? last : null;
    let asked = last?.asked ?? null;
    let settled = false;
    let timer;
    const note2 = (request) => {
      const texts = textBlocks()?.map(({ text }) => text);
      store(KEY, { asked: request, at: Date.now(), page: pagePath, version: version(), ...texts ? { texts } : {} });
    };
    const show = () => {
      if (!coming || !document.body) return;
      const { texts, asked: request } = coming;
      const busy = readFollowed()?.busy === true;
      coming = null;
      const answered2 = asked === request;
      const change = answered2 && !busy && texts ? largestChange(texts, textBlocks() ?? []) : null;
      if (settled) unstore(KEY);
      else if (!answered2 || !busy) note2(asked ?? request);
      if (change) bringIntoView(change);
    };
    const showIn = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(show, ms);
    };
    fromShell.set("__frame_size_poke", () => coming && showIn(DRAWN_MS));
    const follow2 = (id) => {
      const request = typeof id === "string" ? id : null;
      settled = !request;
      if (settled && !coming) unstore(KEY);
      if (!request || request === asked) return;
      asked = request;
      if (!coming) note2(request);
    };
    fromShell.set("__frame_asked", ({ id }) => follow2(id));
    if (known !== void 0) follow2(known);
    if (coming) void loaded.then(() => coming && !timer && showIn(LOADED_MS));
    const left = (ev) => {
      const now2 = ev.isTrusted ? readFollowed() : null;
      if (now2 && !now2.busy) store(KEY, { ...now2, texts: void 0, busy: true });
    };
    for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) addEventListener(type, left, { capture: true, passive: true });
  }

  // packages/server-sdk/src/frame/client/page/links.ts
  function versionIn(path) {
    const [, server, version2, page] = path.split("/", 4);
    return server === "_f" && version2 && version2.length <= 128 && page !== void 0 ? `/_f/${version2}/` : null;
  }
  var pageRoot = () => {
    const version2 = versionIn(location.pathname);
    return version2 === null ? null : new URL(version2, location.origin);
  };
  var isChromium = (() => {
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
  var targetOf = (el) => (el.getAttribute("target") ?? document.querySelector("base[target]")?.getAttribute("target") ?? "").toLowerCase();
  var asksNewTab = (ev) => ev.type === "auxclick" || ev.metaKey || ev.ctrlKey || ev.shiftKey;
  var opensElsewhere = (ev, el) => asksNewTab(ev) || ev.altKey || !["", "_self", "_top", "_parent"].includes(targetOf(el));
  var plainClick = (ev, el) => ev.button === 0 && !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) && !(el instanceof HTMLElement && el.isContentEditable);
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
  var prevented = (ev) => Reflect.get(Event.prototype, "defaultPrevented", ev) === true;
  function urlOf(href, base = document.baseURI) {
    try {
      return new URL(href, base);
    } catch {
      return null;
    }
  }
  var lastBlocked = 0;
  function blocked(kind) {
    const now2 = Date.now();
    if (now2 - lastBlocked < 1e3) return;
    lastBlocked = now2;
    post({ __frame_blocked: true, kind });
  }
  var byKey = false;
  var noteInput = (ev) => {
    if (!ev.repeat) byKey = ev.type === "keydown";
  };
  var enterIsOurs = false;
  function onEnter(ev) {
    if (ev.key !== "Enter" || ev.isComposing || ev.keyCode === 229) return;
    if (!ev.repeat) enterIsOurs = true;
    else if (!enterIsOurs) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
  }
  var WEB = ["http:", "https:"];
  var APPS = ["mailto:", "sms:", "tel:"];
  function openOutside(ev, protocols) {
    const el = linkOf(ev);
    const href = el && hrefOf(el);
    if (!el || !href || href.trim()[0] === "#") return;
    const url = urlOf(href);
    if (!url || !protocols.includes(url.protocol) || url.origin === location.origin) return;
    if (protocols === APPS && !plainClick(ev, el)) return;
    Event.prototype.preventDefault.call(ev);
    post({ __frame_nav: true, url: url.href, rawHref: href, newTab: opensElsewhere(ev, el), ...asksNewTab(ev) ? { newTabGesture: true } : {}, ...ev.isTrusted ? { byKey } : {} });
  }
  function onOutsideLink(ev) {
    if (ev.type !== "auxclick" || ev.button === 1) openOutside(ev, WEB);
  }
  function onAppLink(ev) {
    if (!prevented(ev)) openOutside(ev, APPS);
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
    const version2 = versionIn(to.pathname);
    const toPath = to.pathname.slice(version2?.length ?? 0).replace(/(^|\/)index\.html$/, "$1");
    const samePage = to.search === "" && version2 !== null && toPath === pagePath;
    if (samePage && (fromRoot || to.hash !== "")) location.assign(new URL(to.hash || "#", location.href).href);
    else if (samePage || version2 === null) blocked("link");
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
  var leavesArtifact = ({ pathname }) => versionIn(pathname) === null && (!pathname.startsWith("/_") || pathname === "/_f" || pathname.startsWith("/_f/"));
  function isAnotherPage(url) {
    const root = pageRoot();
    return !!root && url.host === location.host && url.pathname !== location.pathname && url.pathname.startsWith(root.pathname) && !/^(index\.html)?$/.test(url.pathname.slice(root.pathname.length));
  }
  var MISSING_WAIT_MS = 1500;
  async function goUnlessMissing(stopped, kind) {
    let elsewhere = false;
    const onNavigate = (ev) => {
      const nav = ev;
      if (!nav.destination.sameDocument && nav.downloadRequest === null) elsewhere = true;
    };
    navigation2?.addEventListener("navigate", onNavigate);
    let missing = false;
    try {
      const answer = await fetch(stopped.destination.url, { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(MISSING_WAIT_MS) });
      missing = answer.status === 404 || answer.status === 400;
    } catch {
    }
    navigation2?.removeEventListener("navigate", onNavigate);
    if (elsewhere) return;
    if (missing) blocked(kind);
    else location.assign(stopped.destination.url);
  }
  function onFormSent(ev) {
    if (!pageRoot()) return;
    const form = ev.target;
    const sentBy = (el) => !!el && (el === form || el.form === form);
    takeNavigation(
      ev,
      (nav) => {
        const url = urlOf(nav.destination.url);
        if (!url || url.host !== location.host || nav.destination.sameDocument) return false;
        return nav.formData !== null || sentBy(nav.sourceElement) && (leavesArtifact(url) || isAnotherPage(url));
      },
      (nav) => {
        if (nav.formData !== null || leavesArtifact(new URL(nav.destination.url))) blocked("form");
        else void goUnlessMissing(nav, "form");
      }
    );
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
    if (sameDocument || !plainClick(ev, el) || el.hasAttribute("download") || !["", "_self"].includes(targetOf(el))) return;
    const toHere = (nav) => nav.destination.url === url.href;
    if (leavesArtifact(url)) {
      if (takeNavigation(ev, toHere, () => openInArtifact(url))) return;
      ev.preventDefault();
      openInArtifact(url);
    } else if (isAnotherPage(url)) takeNavigation(ev, toHere, (nav) => void goUnlessMissing(nav, "link"));
  }
  var navigation2 = window.navigation;
  var routed = /* @__PURE__ */ new WeakSet();
  var watchedProto = null;
  function takeNavigation(ev, expected, take) {
    const proto = window.NavigateEvent?.prototype;
    if (!(navigation2 instanceof EventTarget) || !proto || typeof proto.intercept !== "function") return false;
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
      if (!expected(nav)) return;
      navigation2.removeEventListener("navigate", onNavigate);
      if (routed.has(nav) || prevented(nav) || prevented(ev)) return;
      nav.preventDefault();
      take(nav);
    };
    navigation2.addEventListener("navigate", onNavigate);
    setTimeout(() => navigation2.removeEventListener("navigate", onNavigate), 1e3);
    return true;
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
  function byForm({ formData, sourceElement: source }, guess) {
    if (formData !== null) return true;
    if (source === void 0) return guess;
    return source !== null && (source instanceof HTMLFormElement || "form" in source);
  }
  var justPressed = () => navigator.userActivation?.isActive !== false;
  function watchNavigations() {
    if (!(navigation2 instanceof EventTarget) || !("currentEntry" in navigation2)) return;
    const stopped = [...WEB, ...APPS, "blob:", "data:", "about:"];
    navigation2.addEventListener("navigate", (event) => {
      const nav = event;
      if (nav.defaultPrevented || !nav.cancelable || nav.navigationType === "traverse" || nav.downloadRequest !== null) return;
      const url = urlOf(nav.destination.url);
      if (!url || !(isChromium || stopped.includes(url.protocol)) || url.protocol === location.protocol && url.host === location.host) return;
      nav.preventDefault();
      const web = WEB.includes(url.protocol);
      const form = byForm(nav, web && url.search !== "");
      if (!form && (web || APPS.includes(url.protocol))) post({ __frame_nav: true, url: url.href, rawHref: url.href, newTab: false });
      else if (justPressed()) blocked(form ? "form" : "link");
    });
  }
  function askForWindows() {
    const open2 = window.open;
    window.open = function(...args) {
      let opened = null;
      try {
        opened = Reflect.apply(open2, this ?? window, args);
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "InvalidAccessError") throw error;
      }
      const url = opened || args[0] === void 0 ? null : urlOf(String(args[0]));
      const target = String(args[1] ?? "").toLowerCase();
      const newWindow = ["", "_blank"].includes(target) || !["_self", "_parent", "_top"].includes(target) && !hasFrameNamed(target);
      if (url && newWindow && justPressed() && WEB.includes(url.protocol) && url.origin !== location.origin) post({ __frame_nav: true, url: url.href, newTab: true, windowOpen: true });
      return opened;
    };
  }
  function followLinks() {
    addEventListener("keydown", noteInput, true);
    addEventListener("keydown", onEnter, true);
    addEventListener("blur", () => enterIsOurs = false);
    addEventListener("pointerdown", noteInput, true);
    addEventListener("click", onOutsideLink, true);
    addEventListener("auxclick", onOutsideLink, true);
    addEventListener("click", onAppLink);
    addEventListener("click", onFragmentLink);
    addEventListener("auxclick", onFragmentLink);
    addEventListener("click", onBasedFragment);
    addEventListener("click", onArtifactLink);
    addEventListener("click", onPdfLink);
    addEventListener("formdata", onFormSent, true);
    askForWindows();
    watchNavigations();
  }

  // packages/server-sdk/src/frame/client/page/lost-files.ts
  var FIRST_WAIT_MS = 1e3;
  var LONGEST_WAIT_MS = 8e3;
  var MAX_REFUSALS = 3;
  function fileOf(target) {
    if (target instanceof HTMLImageElement) return target;
    return target instanceof HTMLLinkElement && target.relList.contains("stylesheet") ? target : null;
  }
  var addressOf = (file) => file instanceof HTMLImageElement ? file.currentSrc || file.src : file.href;
  function wasAnswered(address) {
    const timing = performance.getEntriesByName(address, "resource").at(-1);
    return timing instanceof PerformanceResourceTiming && timing.responseStatus >= 400 && timing.responseStatus < 500;
  }
  function loadAgain(file) {
    const attributes = file instanceof HTMLImageElement ? ["srcset", "src"] : ["href"];
    const values = attributes.map((name) => file.getAttribute(name));
    for (const name of attributes) file.removeAttribute(name);
    attributes.forEach((name, i) => values[i] !== null && file.setAttribute(name, values[i]));
  }
  var askServer = () => fetch(location.pathname, { method: "HEAD", cache: "no-store" }).then(
    ({ status }) => status,
    () => 0
  );
  function loadLostFilesAgain(ask = askServer) {
    const lost = /* @__PURE__ */ new Map();
    let wait2 = FIRST_WAIT_MS;
    let refusals = 0;
    let timer;
    const askLater = () => {
      clearTimeout(timer);
      if (lost.size) timer = setTimeout(() => void askNow(), wait2 * (1 + Math.random()));
    };
    const askNow = async () => {
      if (document.hidden) return;
      const status = await ask();
      if (status >= 200 && status < 300) {
        const files = [...lost];
        lost.clear();
        wait2 = FIRST_WAIT_MS;
        refusals = 0;
        for (const [file, address] of files) {
          const shows = file instanceof HTMLImageElement && file.naturalWidth > 0;
          if (file.isConnected && !shows && addressOf(file) === address) loadAgain(file);
        }
      } else if (status === 410 || status >= 300 && status < 500 && ++refusals > MAX_REFUSALS) {
        lost.clear();
      } else {
        wait2 = Math.min(wait2 * 2, LONGEST_WAIT_MS);
        askLater();
      }
    };
    const askSoon = () => {
      wait2 = FIRST_WAIT_MS;
      askLater();
    };
    addEventListener(
      "error",
      (ev) => {
        const file = fileOf(ev.target);
        const address = file ? addressOf(file) : "";
        if (!file || !address.startsWith(`${location.origin}/`) || wasAnswered(address)) return;
        const first = !lost.size;
        lost.set(file, address);
        if (first) askLater();
      },
      true
    );
    addEventListener("online", askSoon);
    document.addEventListener("visibilitychange", askSoon);
  }

  // packages/server-sdk/src/frame/client/page/modules.ts
  var MODULE_LOAD_MS = 15e3;
  var MOST_STARTS = 20;
  var earlyErrors = [];
  var noteEarlyError = (error) => {
    if (earlyErrors.length < 10) earlyErrors.push(error instanceof Error ? error.message : String(error));
  };
  var onEarlyError = (ev) => noteEarlyError(ev.message);
  var onEarlyRejection = (ev) => noteEarlyError(ev.reason);
  function onDemand(slot, src, takesErrors = false, given = {}) {
    let handle = null;
    let waiting2 = null;
    let failedStarts = 0;
    return (command) => {
      if (handle) return handle(command);
      if (failedStarts >= MOST_STARTS) return;
      if (waiting2) {
        if (waiting2.length < 32) waiting2.push(command);
        return;
      }
      waiting2 = [command];
      let over = false;
      const done = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        Reflect.deleteProperty(window, slot);
        if (!handle) waiting2 = null;
      };
      const timer = setTimeout(done, MODULE_LOAD_MS);
      Object.defineProperty(window, slot, {
        configurable: true,
        value: (start2) => {
          if (handle || over) return;
          let started;
          try {
            started = start2({ send: post, errors: takesErrors ? [...earlyErrors] : [], ...given });
          } catch (error) {
            failedStarts++;
            done();
            throw error;
          }
          if (takesErrors) {
            removeEventListener("error", onEarlyError);
            removeEventListener("unhandledrejection", onEarlyRejection);
            earlyErrors.length = 0;
          }
          handle = started;
          const queued2 = waiting2 ?? [];
          waiting2 = null;
          done();
          for (const m of queued2) started(m);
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
  function keepEarlyErrors() {
    addEventListener("error", onEarlyError);
    addEventListener("unhandledrejection", onEarlyRejection);
  }

  // packages/server-sdk/src/frame/client/page/queued-sounds.ts
  var queued = /* @__PURE__ */ new Map();
  var ONE_MOMENT_MS = 100;
  function noteQueuedSounds(win, standsStill) {
    const any = win.AudioScheduledSourceNode?.prototype;
    const buffered = win.AudioBufferSourceNode?.prototype;
    if (!any || !buffered) return;
    const add = (source, when, length) => {
      if (!standsStill() || !(source.context instanceof win.AudioContext) || source.context.state === "running") return;
      const delay = Math.round(Math.max(when - source.context.currentTime, 0) * 1e3);
      queued.set(source, { source, startedAt: performance.now(), delay, length, stopsAt: Infinity });
    };
    const start2 = any.start;
    any.start = function(when = 0) {
      start2.call(this, when);
      add(this, when, Infinity);
    };
    const startBuffer = buffered.start;
    buffered.start = function(when = 0, offset = 0, duration) {
      if (duration === void 0) startBuffer.call(this, when, offset);
      else startBuffer.call(this, when, offset, duration);
      const seconds = duration ?? (this.loop ? Infinity : (this.buffer?.duration ?? 0) - offset);
      add(this, when, seconds / (this.playbackRate.value || 1));
    };
    const stop2 = any.stop;
    any.stop = function(when = 0) {
      stop2.call(this, when);
      const sound = queued.get(this);
      if (sound) sound.stopsAt = when;
    };
  }
  function lasts(sound) {
    return Math.min(sound.delay / 1e3 + sound.length, Math.max(sound.stopsAt - sound.source.context.currentTime, 0));
  }
  function dropLateSounds(goesOn, wasPlaying) {
    const now2 = performance.now();
    const newest = /* @__PURE__ */ new Map();
    for (const sound of [...queued.values()].reverse()) {
      const context = sound.source.context;
      if (!goesOn(context)) continue;
      const series = wasPlaying(context) ? context : null;
      const last = newest.get(series) ?? /* @__PURE__ */ new Map();
      newest.set(series, last);
      const followedBy = last.get(sound.delay);
      if (followedBy === void 0) last.set(sound.delay, sound.startedAt);
      else if (followedBy - sound.startedAt > ONE_MOMENT_MS && lasts(sound) < (now2 - sound.startedAt) / 1e3) sound.source.stop();
    }
  }
  function forgetQueuedSounds() {
    queued.clear();
  }

  // packages/server-sdk/src/frame/client/page/playback.ts
  var MAX_WAITING = 256;
  var SHORT_SOUND_S = 3;
  var LOOK_MS = 1e3;
  var away = false;
  var looking;
  var players = /* @__PURE__ */ new Set();
  var wakeLocks = /* @__PURE__ */ new Set();
  var paused = /* @__PURE__ */ new Map();
  var waiting = /* @__PURE__ */ new Map();
  var isMedia = (player) => "currentSrc" in player;
  var plays = (player) => isMedia(player) ? !player.paused && !player.ended : player.state === "running";
  var aborted = (message) => new DOMException(message, "AbortError");
  var tooLate = () => aborted("play() was not carried out because the artifact was hidden when it was called; call play() again if playback is still wanted");
  var quiet = () => {
  };
  var natives = null;
  var start = (player) => natives === null ? Promise.resolve() : isMedia(player) ? natives.play(player) : natives.resume(player);
  function note(player) {
    for (const known of players) if (isMedia(known) ? known.paused : known.state === "closed") players.delete(known);
    players.add(player);
  }
  function stop(player, before) {
    if (!natives || !plays(player)) return;
    if (!paused.has(player)) paused.set(player, { inDocument: isMedia(player) && player.isConnected, before });
    if (isMedia(player)) natives.pause(player);
    else natives.suspend(player).catch(quiet);
  }
  function wait(player) {
    const inDocument = isMedia(player) && player.isConnected;
    const already = waiting.get(player);
    if (already) {
      already.inDocument = inDocument;
      return already.answer;
    }
    if (waiting.size >= MAX_WAITING) return Promise.reject(tooLate());
    let settle = quiet;
    const answer = new Promise((resolve, reject) => {
      settle = (outcome) => outcome instanceof DOMException ? reject(outcome) : resolve(outcome);
    });
    waiting.set(player, { inDocument, answer, settle });
    return answer;
  }
  function stoppedByPage(player) {
    paused.delete(player);
    const asked = waiting.get(player);
    waiting.delete(player);
    asked?.settle(isMedia(player) ? aborted("The play() request was interrupted by a call to pause()") : void 0);
  }
  var patched = /* @__PURE__ */ new WeakSet();
  function patchMedia(win) {
    const media = win.HTMLMediaElement.prototype;
    const { play, pause } = media;
    media.play = function() {
      note(this);
      if (!away) return play.call(this);
      stop(this, false);
      return wait(this);
    };
    media.pause = function() {
      stoppedByPage(this);
      pause.call(this);
    };
    const context = win.AudioContext?.prototype;
    const resume = context?.resume;
    const suspend = context?.suspend;
    natives ??= {
      play: (el) => play.call(el),
      pause: (el) => pause.call(el),
      resume: (ctx) => resume?.call(ctx) ?? Promise.resolve(),
      suspend: (ctx) => suspend?.call(ctx) ?? Promise.resolve()
    };
    if (!context || !win.AudioNode) return;
    const found = (ctx) => {
      if (!(ctx instanceof win.AudioContext) || players.has(ctx)) return;
      note(ctx);
      ctx.addEventListener("statechange", () => away && stop(ctx, false));
      if (away) stop(ctx, false);
    };
    const { connect } = win.AudioNode.prototype;
    win.AudioNode.prototype.connect = function(...args) {
      found(this.context);
      return Reflect.apply(connect, this, args);
    };
    context.resume = function() {
      found(this);
      return away ? wait(this) : resume.call(this);
    };
    context.suspend = function() {
      stoppedByPage(this);
      return suspend.call(this);
    };
    noteQueuedSounds(win, () => away);
  }
  function patchWakeLock(win) {
    const lock = win.WakeLock?.prototype;
    if (!lock) return;
    const { request } = lock;
    lock.request = async function(...args) {
      if (away) throw new DOMException("The requesting page is not visible: the panel showing it is closed.", "NotAllowedError");
      const held = await request.apply(this, args);
      if (away) await held.release();
      else {
        for (const known of wakeLocks) if (known.released) wakeLocks.delete(known);
        wakeLocks.add(held);
      }
      return held;
    };
  }
  var documents = /* @__PURE__ */ new Set();
  function watch(win) {
    if (win.HTMLMediaElement && !patched.has(win.HTMLMediaElement)) {
      patched.add(win.HTMLMediaElement);
      patchMedia(win);
      patchWakeLock(win);
    }
    const doc = win.document;
    if (documents.has(doc)) return;
    for (const known of documents) if (known.defaultView === null) documents.delete(known);
    documents.add(doc);
    doc.addEventListener("play", (ev) => away && ev.target instanceof win.HTMLMediaElement && stop(ev.target, false), true);
    const watchFrame = (el) => {
      if (!(el instanceof win.HTMLIFrameElement)) return;
      try {
        const inner = el.contentWindow;
        if (inner?.document) watch(inner);
      } catch {
      }
    };
    doc.addEventListener("load", (ev) => watchFrame(ev.target), true);
    for (const frame of doc.querySelectorAll("iframe")) watchFrame(frame);
  }
  function* playersIn(root) {
    yield* root.querySelectorAll("audio,video");
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) yield* playersIn(el.shadowRoot);
  }
  function stopAll(before) {
    for (const player of [...players, ...[...documents].flatMap((doc) => [...playersIn(doc)])]) stop(player, before);
  }
  var isOver = (media) => media.duration <= SHORT_SOUND_S && !media.loop && !media.muted && media.volume > 0;
  function staysStopped(player, inDocument) {
    if (!isMedia(player)) return void 0;
    if (inDocument && !player.isConnected) return aborted("The play() request was interrupted because the media was removed from the document");
    return !paused.get(player)?.before && isOver(player) ? tooLate() : void 0;
  }
  function goOn() {
    dropLateSounds((context) => paused.has(context) || waiting.has(context), (context) => paused.get(context)?.before === true);
    for (const [player, asked] of waiting) asked.settle(staysStopped(player, asked.inDocument) ?? start(player));
    for (const [player, { inDocument }] of paused) {
      if (!waiting.has(player) && !staysStopped(player, inDocument) && (isMedia(player) || player.state !== "closed")) start(player).catch(quiet);
    }
    waiting.clear();
    paused.clear();
    forgetQueuedSounds();
  }
  function setAway(on) {
    if (on === away) return;
    away = on;
    clearInterval(looking);
    if (!on) return goOn();
    stopAll(true);
    looking = setInterval(() => stopAll(false), LOOK_MS);
    for (const lock of wakeLocks) lock.release().catch(quiet);
    wakeLocks.clear();
    for (const { defaultView } of documents) defaultView?.speechSynthesis?.cancel();
  }
  function watchPlayback() {
    watch(window);
  }

  // packages/server-sdk/src/frame/client/print/boxes.ts
  var childrenOf = (element) => [...element.querySelectorAll(":scope > *")];
  var bodyElements = () => [...document.querySelectorAll("body, body *")];
  function ancestors(element) {
    const found = [];
    for (let at = element.parentElement; at && at !== document.documentElement; at = at.parentElement) found.push(at);
    return found;
  }
  var mentions = (value, ...words) => words.some((word) => value.includes(word));
  var isSeen = (element) => element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
  var sharedSize = (one, other) => [
    Math.min(one.right, other.right) - Math.max(one.left, other.left),
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)
  ];
  function* seenTexts() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const { currentNode: node } = walker;
      const box = node.parentElement;
      if (!(node instanceof Text) || !box || !/\S/.test(node.data) || !isSeen(box)) continue;
      const range = new Range();
      range.selectNodeContents(node);
      yield { node, box, range };
    }
  }
  function hasColumns(element) {
    const { columnCount, columnWidth, columnGap, display } = getComputedStyle(element);
    const [count, width, gap] = [Number(columnCount), parseFloat(columnWidth), parseFloat(columnGap) || 0];
    if (!(count > 1 || width > 0) || count === 1 || /flex|grid/.test(display) || element.getClientRects().length === 0) return false;
    return !(width > 0 && element.clientWidth > 0 && element.clientWidth < 2 * width + gap);
  }
  var topOf = (element) => element.getBoundingClientRect().top + scrollY;
  function reachesBelow(height, at = document.body) {
    return childrenOf(at).some((element) => {
      const { position, overflowY } = getComputedStyle(element);
      if (position === "fixed") return false;
      if (isSeen(element) && element.getBoundingClientRect().height > 0 && topOf(element) >= height) return true;
      return (overflowY === "visible" || element.scrollHeight <= element.clientHeight) && reachesBelow(height, element);
    });
  }
  var pageHeight = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  function shadowRoots(root = document) {
    const found = [];
    for (const { shadowRoot } of root.querySelectorAll("*")) if (shadowRoot instanceof ShadowRoot) found.push(shadowRoot, ...shadowRoots(shadowRoot));
    return found;
  }
  var documentAndShadows = () => [document, ...shadowRoots()];
  var isAppleBrowser = () => navigator.vendor.startsWith("Apple");

  // packages/server-sdk/src/frame/client/print/places.ts
  var scrollBack = (box, { left, top }) => box.scrollTo({ left, top, behavior: "instant" });
  function keepPlaces() {
    const scrolled = [...document.querySelectorAll("*")].filter((box) => box.scrollTop || box.scrollLeft).map((box) => ({ box, place: { left: box.scrollLeft, top: box.scrollTop } }));
    return () => scrolled.forEach(({ box, place: place2 }) => scrollBack(box, place2));
  }
  var WIDTHS_KEPT = 4;
  var RESIZED_BACK_MS = 1e3;
  var ScrollPlaces = class {
    #places = /* @__PURE__ */ new Map();
    /** While this is above 0 nothing is noted: the page is laid out for paper. */
    #holds = 0;
    constructor() {
      const onScroll = ({ target }) => {
        const box = target === document ? document.scrollingElement : target;
        if (box instanceof Element && this.#holds === 0) this.note(box);
      };
      addEventListener("scroll", onScroll, { capture: true, passive: true });
      addEventListener("resize", () => this.#noteAll());
    }
    note(box) {
      if (box.getClientRects().length === 0) return;
      let widths = this.#places.get(box);
      if (!widths) {
        this.#forgetGone();
        this.#places.set(box, widths = /* @__PURE__ */ new Map());
      }
      widths.delete(innerWidth);
      widths.set(innerWidth, { left: box.scrollLeft, top: box.scrollTop });
      const [oldest] = widths.keys();
      if (widths.size > WIDTHS_KEPT) widths.delete(oldest);
    }
    /** Notes where everything is now, and then nothing until the result is called. */
    hold() {
      for (const box of document.querySelectorAll("*")) if (box.scrollTop || box.scrollLeft) this.note(box);
      this.#holds++;
      return () => {
        this.#holds--;
        this.#noteAll();
      };
    }
    /**
     * Scrolls everything to where it was at this width: now, and once more when the window has its size again. `before` runs
     * ahead of each time. The result ends the wait.
     */
    restore(before, onDone) {
      const back = () => {
        before();
        for (const [box, widths] of this.#places) {
          const place2 = widths.get(innerWidth);
          if (place2) scrollBack(box, place2);
        }
      };
      const end = () => {
        if (!waits.signal.aborted) {
          waits.abort();
          clearTimeout(timer);
          onDone();
        }
      };
      const waits = new AbortController();
      const timer = setTimeout(end, RESIZED_BACK_MS);
      back();
      addEventListener("resize", () => (back(), end()), { signal: waits.signal });
      return end;
    }
    #noteAll() {
      if (this.#holds > 0) return;
      this.#forgetGone();
      for (const box of [...this.#places.keys()]) this.note(box);
    }
    #forgetGone() {
      for (const box of this.#places.keys()) if (!box.isConnected) this.#places.delete(box);
    }
  };

  // packages/server-sdk/src/frame/client/print/undo.ts
  function tried(step) {
    try {
      step();
    } catch {
    }
  }
  function styleOf(owner) {
    const style = Reflect.get(owner, "style");
    return style instanceof CSSStyleDeclaration ? style : null;
  }
  function written(style, name) {
    const isSet = Array.from(style).includes(name);
    for (let own = name; isSet && own; own = own.slice(0, Math.max(0, own.lastIndexOf("-")))) {
      const value = style.getPropertyValue(own);
      if (value) return [own, value, style.getPropertyPriority(own)];
    }
    return [name, style.getPropertyValue(name), style.getPropertyPriority(name)];
  }
  var longhands = /* @__PURE__ */ new Map();
  function setBy(name) {
    let names = longhands.get(name);
    if (!names) longhands.set(name, names = Array.from(scratch(`${name}:inherit`)));
    return names.length > 0 ? names : [name];
  }
  function writtenBack(style, name) {
    const before = setBy(name).map((own) => written(style, own));
    return () => before.forEach((declaration) => style.setProperty(...declaration));
  }
  var Changes = class {
    #steps = [];
    get any() {
      return this.#steps.length > 0;
    }
    /** Notes how to take a change back that was made just now. */
    add(undo) {
      this.#steps.push(undo);
    }
    undo() {
      const steps = this.#steps.splice(0);
      while (steps.length) tried(steps.pop());
    }
    /** Takes over what another list has noted. */
    absorb(other) {
      this.#steps.push(...other.#steps.splice(0));
    }
    /** Inline styles that win over the page's own. */
    force(element, styles) {
      const style = styleOf(element);
      if (!style) return;
      for (const [name, value] of Object.entries(styles)) {
        this.add(writtenBack(style, name));
        style.setProperty(name, value, "important");
      }
    }
    /** The same, but what the page itself writes there in the meantime stays when the change is taken back. */
    forceForNow(element, styles) {
      const style = styleOf(element);
      if (!style) return;
      for (const [name, value] of Object.entries(styles)) {
        const back = writtenBack(style, name);
        style.setProperty(name, value, "important");
        const ours = style.getPropertyValue(name) + style.getPropertyPriority(name);
        this.add(() => {
          if (style.getPropertyValue(name) + style.getPropertyPriority(name) === ours) back();
        });
      }
    }
    /** A style sheet after all of the page's. */
    sheet(css) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      this.add(() => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
      });
    }
    listen(target, type, listener, options) {
      target.addEventListener(type, listener, options);
      this.add(() => target.removeEventListener(type, listener, options));
    }
  };
  var scratch = (text) => {
    const { style } = document.createElement("i");
    style.cssText = text;
    return style;
  };
  function saysTheSame(one, other) {
    if (one === other) return true;
    const [first, second] = [scratch(one), scratch(other)];
    const names = Array.from(first);
    if (names.length !== second.length) return false;
    if (names.some((name) => first.getPropertyValue(name) === "")) return first.cssText === second.cssText;
    return names.every((name) => first.getPropertyValue(name) === second.getPropertyValue(name) && first.getPropertyPriority(name) === second.getPropertyPriority(name));
  }
  function keepStyleTexts(roots) {
    const styled = () => roots().flatMap((root) => [...root.querySelectorAll("[style]")]);
    const textOf = (element) => element.getAttribute("style");
    const texts = new Map(styled().map((element) => [element, textOf(element)]));
    return () => {
      for (const element of styled()) {
        const text = texts.get(element) ?? null;
        if (!saysTheSame(text ?? "", textOf(element) ?? "")) continue;
        if (text === null) element.removeAttribute("style");
        else if (text !== textOf(element)) element.setAttribute("style", text);
      }
    };
  }

  // packages/server-sdk/src/frame/client/print/rules.ts
  function rulesIn(source) {
    const holder = source instanceof CSSImportRule ? source.styleSheet : source;
    try {
      const rules = holder && Reflect.get(holder, "cssRules");
      return rules instanceof CSSRuleList ? Array.from(rules) : [];
    } catch {
      return [];
    }
  }
  function mediaOf(source) {
    const media = Reflect.get(source, "media");
    return media instanceof MediaList ? media : null;
  }
  function* styleParts(sources) {
    for (const source of sources) {
      const media = mediaOf(source);
      if (media) yield media;
      const style = styleOf(source);
      if (style) yield style;
      yield* styleParts(rulesIn(source));
    }
  }
  var sheetsOf = (root) => [...root.styleSheets, ...root.adoptedStyleSheets ?? []];
  function askedFor(query, { medium, colors }) {
    const [holds, fails] = medium === "screen" ? ["screen", "print"] : ["print", "screen"];
    const asked = query.replaceAll(holds, "all").replaceAll(fails, "tty");
    if (colors !== "light") return asked;
    return asked.replace(/prefers-color-scheme\s*:\s*([\w-]+)/g, (_all, scheme) => scheme === "dark" ? "max-width: 0px" : "min-width: 0px");
  }
  var VIEWPORT_LENGTH = /(?<!\w)([\d.]+)[dsl]?(vh|vmin|vmax)\b/g;
  var ADDRESS = /(url\((?:"[^"]*"|[^)]*)\))/;
  function inPixels(value, reading) {
    const { height, medium, colors } = reading;
    const wholeWindow = colors !== void 0 || medium === "screen";
    const units = { vh: height, ...wholeWindow && { vmin: Math.min(height, innerWidth), vmax: Math.max(height, innerWidth) } };
    return value.split(ADDRESS).map((part, i) => i % 2 ? part : part.replace(VIEWPORT_LENGTH, (length, amount, unit) => unit in units ? `${Number(amount) * units[unit] / 100}px` : length)).join("");
  }
  var SHORTHANDS = ["font", "padding", "margin", "inset", "gap"];
  function readRules(root, reading, changes) {
    const writes = [];
    const rewrite = (write, back) => {
      writes.push(write);
      changes.add(back);
    };
    const styled = [...root.querySelectorAll("[style*=vh], [style*=vm]")].map(styleOf);
    for (const part of [...styleParts(sheetsOf(root)), ...styled]) {
      if (part instanceof MediaList) {
        const query = part.mediaText;
        const asks = mentions(query, "print", "screen", "height", "orientation", "aspect") || reading.colors && query.includes("prefers-color-scheme");
        if (!reading.medium || !asks) continue;
        const answer = matchMedia(askedFor(query, reading)).matches ? "all" : "not all";
        rewrite(() => part.mediaText = answer, () => part.mediaText = query);
      } else if (part) {
        for (const name of [...Array.from(part), ...part.cssText.includes("var(") ? SHORTHANDS : []]) {
          const value = part.getPropertyValue(name);
          const pixels = inPixels(value, reading);
          if (pixels === value) continue;
          const priority = part.getPropertyPriority(name);
          rewrite(() => part.setProperty(name, pixels, priority), () => part.setProperty(name, value, priority));
        }
      }
    }
    for (const write of writes) write();
  }

  // packages/server-sdk/src/frame/client/page/drawings.ts
  var SAMPLE_SIDE = 512;
  function sampleOf(canvas) {
    try {
      const context = new OffscreenCanvas(SAMPLE_SIDE, SAMPLE_SIDE).getContext("2d");
      context.drawImage(canvas, 0, 0, SAMPLE_SIDE, SAMPLE_SIDE);
      return new Uint32Array(context.getImageData(0, 0, SAMPLE_SIDE, SAMPLE_SIDE).data.buffer);
    } catch {
      return null;
    }
  }
  function pixelsOf(canvas) {
    try {
      const context = canvas instanceof HTMLCanvasElement ? canvas.getContext("2d") : canvas.getContext("2d");
      return context?.getImageData(0, 0, canvas.width, canvas.height) ?? null;
    } catch {
      return null;
    }
  }
  var isSameSize = (one, other) => one.width === other.width && one.height === other.height;
  function isCleared(now2, before) {
    if (!now2 || !before) return false;
    const [pixels, was] = [new Uint32Array(now2.data.buffer), new Uint32Array(before.data.buffer)];
    const drawn = pixels.reduce((count, pixel2) => count + (pixel2 === pixels[0] ? 0 : 1), 0);
    if (!isSameSize(now2, before)) return drawn === 0;
    const drawnBefore = was.reduce((count, pixel2) => count + (pixel2 === was[0] ? 0 : 1), 0);
    const added = pixels.reduce((count, pixel2, at) => count + (pixel2 !== pixels[0] && pixel2 !== was[at] ? 1 : 0), 0);
    return drawn < drawnBefore && added <= drawn * 0.05;
  }
  function paperCopy(image) {
    const copy = new OffscreenCanvas(image.width, image.height);
    copy.getContext("2d").putImageData(image, 0, 0);
    return copy;
  }
  function putBack(canvas, image, withSize) {
    const context = canvas.getContext("2d");
    if (!withSize) {
      context.save();
      context.resetTransform();
      context.drawImage(paperCopy(image), 0, 0, canvas.width, canvas.height);
      context.restore();
      return;
    }
    if (canvas.width !== image.width || canvas.height !== image.height) {
      const { fillStyle, strokeStyle, lineWidth, lineCap, lineJoin } = context;
      const transform = context.getTransform();
      Object.assign(canvas, { width: image.width, height: image.height });
      Object.assign(context, { fillStyle, strokeStyle, lineWidth, lineCap, lineJoin });
      context.setTransform(transform);
    }
    context.putImageData(image, 0, 0);
  }
  function isClipped(canvas) {
    if (getComputedStyle(canvas).position === "fixed") return false;
    const { top, right, bottom, left } = canvas.getBoundingClientRect();
    const windows = ancestors(canvas).filter((box) => box !== document.body && getComputedStyle(box).overflow !== "visible");
    return windows.map((box) => box.getBoundingClientRect()).some((shown) => Math.max(shown.top - top, shown.left - left, bottom - shown.bottom, right - shown.right) > 1);
  }
  var LOOKS_TAKEN_OVER = ["border-width", "filter", "mix-blend-mode", "object-fit", "object-position", "opacity", "padding", "transform", "transform-origin", "visibility", "z-index"];
  function layOver(cover, canvas) {
    const write = (styles) => Object.entries(styles).forEach(([name, value]) => cover.style.setProperty(name, value, "important"));
    cover.style.cssText = "all:unset!important";
    write({ position: "absolute", "pointer-events": "none", "box-sizing": "border-box", border: "0 solid transparent", width: "0", height: "0", left: "0", top: "0" });
    canvas.after(cover);
    const from = cover.getBoundingClientRect().left;
    write({ left: "100px" });
    const scale = (cover.getBoundingClientRect().left - from) / 100 || 1;
    const looks = getComputedStyle(canvas);
    write({ left: "0", width: `${canvas.offsetWidth}px`, height: `${canvas.offsetHeight}px`, ...Object.fromEntries(LOOKS_TAKEN_OVER.map((name) => [name, looks.getPropertyValue(name)])) });
    const [own, target] = [cover.getBoundingClientRect(), canvas.getBoundingClientRect()];
    write({ left: `${(target.left - own.left) / scale}px`, top: `${(target.top - own.top) / scale}px` });
  }
  var PUT_BACK_MS = [0, 200, 600];
  var RESIZE_MS = 1e3;
  var COPY_EVERY_MS = 1e3;
  var CLEARED_KEPT_MS = 3e4;
  var DRAG_PX2 = { touch: 16, other: 5 };
  var Drawings = class {
    #drawn = /* @__PURE__ */ new Set();
    /** The drawings as they were when the print began, and how wide the window was then; 0: not known. */
    #kept = /* @__PURE__ */ new Map();
    #keptWidth = 0;
    /** An `afterprint` is to come for the print that is going on. */
    #awaitsEnd = false;
    #timers = [];
    #forget;
    #resizedAt = -Infinity;
    #covers = /* @__PURE__ */ new Map();
    #copies = null;
    /** The kept drawings are copies from before a resize that came ahead of the print. */
    #isFromCopies = false;
    /** `onDrawn` runs after a person may have drawn something. */
    constructor(onDrawn) {
      this.#watchPresses(onDrawn);
      addEventListener("resize", () => {
        this.#resizedAt = performance.now();
        if (this.#isFromCopies && this.#awaitsEnd) this.cover();
        if (this.#kept.size === 0) return;
        this.#putBackSoon();
        if (!this.#awaitsEnd) this.#forgetAfter(700);
      });
      addEventListener("afterprint", () => {
        this.#removeCovers();
        this.end();
      });
    }
    /** The canvases with a drawing that are in the page. */
    get canvases() {
      return [...this.#drawn].filter((canvas) => canvas.isConnected);
    }
    /** Where the drawing of a canvas shows: on a copy laid over it, or on the canvas. */
    shownOn(canvas) {
      return this.#covers.get(canvas) ?? canvas;
    }
    /** A print begins. `awaitsEnd`: `afterprint` will say when it is over. */
    keep(awaitsEnd) {
      clearTimeout(this.#forget);
      this.#awaitsEnd ||= awaitsEnd;
      const copies = awaitsEnd && this.#copies?.isNeeded(this.#hasJustResized) ? this.#copies : null;
      if (this.#kept.size === 0) {
        this.#isFromCopies = false;
        this.#keptWidth = awaitsEnd ? innerWidth : 0;
        for (const canvas of this.canvases) {
          const image = pixelsOf(copies?.of(canvas) ?? canvas);
          if (image) this.#kept.set(canvas, image);
        }
      }
      if (copies) {
        this.#isFromCopies = true;
        this.#keptWidth = copies.width;
      }
    }
    /** While the page is as wide as the paper, drawings that it cleared are covered with their copies. */
    cover() {
      if (!this.#isFromCopies || innerWidth === this.#keptWidth) return this.#removeCovers();
      for (const [canvas, image] of this.#kept) {
        const known = this.#covers.get(canvas);
        if (!isCleared(pixelsOf(canvas), image) || isClipped(canvas)) {
          known?.remove();
          this.#covers.delete(canvas);
          continue;
        }
        const cover = known ?? Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
        if (!known) cover.getContext("2d").putImageData(image, 0, 0);
        this.#covers.set(canvas, cover);
        layOver(cover, canvas);
      }
    }
    /** The print is over: what the page clears in the next two seconds is put back too. */
    end() {
      this.#awaitsEnd = false;
      this.#putBackSoon();
      this.#forgetAfter(2e3);
    }
    get #hasJustResized() {
      return performance.now() - this.#resizedAt < RESIZE_MS;
    }
    #removeCovers() {
      for (const cover of this.#covers.values()) cover.remove();
      this.#covers.clear();
    }
    #forgetAfter(delay) {
      clearTimeout(this.#forget);
      this.#forget = setTimeout(() => this.#kept.clear(), delay);
    }
    #putBackSoon() {
      this.#timers.forEach(clearTimeout);
      const last = PUT_BACK_MS.at(-1);
      this.#timers = (this.#isFromCopies ? [last] : PUT_BACK_MS).map((delay) => setTimeout(() => this.#putBack(delay === last), delay));
    }
    #putBack(isLast) {
      for (const [canvas, image] of this.#kept) {
        const now2 = pixelsOf(canvas);
        if (!now2 || !isCleared(now2, image)) continue;
        const withSize = isSameSize(now2, image) || innerWidth === this.#keptWidth;
        if (withSize || isLast && !this.#isFromCopies) putBack(canvas, image, withSize);
      }
    }
    /** Finds out what is drawn on: a canvas that looks different after a drag that began on it. */
    #watchPresses(onDrawn) {
      let under = [];
      let before = [];
      let start2 = { x: 0, y: 0 };
      let hasMoved = false;
      const listen = (type, listener) => addEventListener(type, listener, { capture: true, passive: true });
      const letGo = () => {
        this.#awaitsEnd = false;
        this.#kept.clear();
      };
      const end = () => {
        const [canvases, samples] = [under, hasMoved || under.some((canvas) => this.#drawn.has(canvas)) ? before : []];
        [under, before] = [[], []];
        if (samples.length === 0) return;
        setTimeout(() => {
          samples.forEach((sample, index) => {
            const canvas = canvases[index];
            const now2 = sample && sampleOf(canvas);
            if (!sample || now2?.some((pixel2, at) => pixel2 !== sample[at])) this.#drawn.add(canvas);
          });
          if (this.#drawn.size > 0 && RecentCopies.areNeeded()) {
            this.#copies ??= new RecentCopies(() => this.canvases, () => this.#kept.size > 0 || this.#hasJustResized, () => this.#resizedAt);
            this.#copies.take();
          }
          onDrawn();
        }, 100);
      };
      listen("pointerdown", ({ clientX: x, clientY: y }) => {
        letGo();
        before = [];
        start2 = { x, y };
        hasMoved = false;
        const hasCanvas = document.querySelector("canvas") !== null;
        under = hasCanvas ? document.elementsFromPoint(x, y).filter((element) => element instanceof HTMLCanvasElement) : [];
      });
      listen("pointermove", ({ buttons, clientX, clientY, pointerType }) => {
        if (under.length === 0) return;
        if (buttons === 0) return end();
        hasMoved ||= Math.hypot(clientX - start2.x, clientY - start2.y) >= (pointerType === "touch" ? DRAG_PX2.touch : DRAG_PX2.other);
        if (before.length === 0) before = under.map(sampleOf);
      });
      listen("pointerup", end);
      listen("pointercancel", () => {
        [under, before] = [[], []];
      });
      addEventListener("keydown", letGo, { capture: true, passive: true });
      addEventListener("keyup", () => this.#copies?.take(), { capture: true, passive: true });
    }
  };
  var RecentCopies = class {
    #canvases;
    #isPaused;
    #copies = /* @__PURE__ */ new Map();
    #resizedAt;
    /** The last resize that was looked into, and whether a canvas was cleared since. */
    #looked = { resizedAt: -Infinity, isCleared: false };
    /** The width of the window when they were made. */
    width = 0;
    /** Chrome on a computer does that. */
    static areNeeded() {
      return navigator.vendor === "Google Inc." && !navigator.userAgent.includes("Android");
    }
    /** `isPaused`: the drawings may be gone just now, or are kept already. */
    constructor(canvases, isPaused, resizedAt) {
      this.#canvases = canvases;
      this.#isPaused = isPaused;
      this.#resizedAt = resizedAt;
      setInterval(() => {
        if (!isPaused() && !this.#hasCleared()) this.take();
      }, COPY_EVERY_MS);
    }
    of(canvas) {
      return this.#copies.get(canvas);
    }
    /** The canvases can not be trusted any more: one was cleared, or the page has just got another width. */
    isNeeded(hasJustResized) {
      return this.#copies.size > 0 && (hasJustResized && innerWidth !== this.width || this.#hasCleared());
    }
    take() {
      if (document.hidden || this.#isPaused()) return;
      this.#looked.isCleared = false;
      this.width = innerWidth;
      const canvases = this.#canvases();
      for (const canvas of this.#copies.keys()) if (!canvases.includes(canvas)) this.#copies.delete(canvas);
      for (const canvas of canvases) {
        const { width, height } = canvas;
        const known = this.#copies.get(canvas);
        try {
          const copy = known?.width === width && known.height === height ? known : new OffscreenCanvas(width, height);
          const context = copy.getContext("2d");
          context.clearRect(0, 0, width, height);
          context.drawImage(canvas, 0, 0);
          this.#copies.set(canvas, copy);
        } catch {
          this.#copies.delete(canvas);
        }
      }
    }
    #hasCleared() {
      const resizedAt = this.#resizedAt();
      if (performance.now() - resizedAt > CLEARED_KEPT_MS) return false;
      if (this.#looked.resizedAt !== resizedAt) this.#looked = { resizedAt, isCleared: [...this.#copies].some(([canvas, copy]) => isCleared(pixelsOf(canvas), pixelsOf(copy))) };
      return this.#looked.isCleared;
    }
  };

  // packages/server-sdk/src/frame/client/print/colors.ts
  var pixel;
  function onePixel() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) context.globalCompositeOperation = "copy";
    return context;
  }
  function channelsOf(color) {
    const plain = /^rgba?\(([\d., ]+)\)$/.exec(color)?.[1]?.split(",").map(Number);
    if (plain && plain.length >= 3) return [plain[0], plain[1], plain[2], (plain[3] ?? 1) * 255];
    if (!CSS.supports("color", color) || !(pixel ??= onePixel())) return [0, 0, 0, 0];
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
    const { data } = pixel.getImageData(0, 0, 1, 1);
    return [data[0], data[1], data[2], data[3]];
  }
  var isFaint = (color) => channelsOf(color)[3] <= 127;
  var isLight = (color) => channelsOf(color)[1] > 127;
  var gradientColors = (image) => image.match(/\b[a-z-]{3,12}\([^()]*\)/g)?.filter((text) => CSS.supports("color", text)) ?? [];

  // packages/server-sdk/src/frame/client/page/light-lines.ts
  var HALF = 127.5;
  var GREY_SPREAD = 48;
  var LINE_PX2 = 11;
  var LONGEST_LOOK_PX = 1024;
  var isGrey = (data, at) => {
    const channels = [data[at], data[at + 1], data[at + 2]];
    return Math.max(...channels) - Math.min(...channels) < GREY_SPREAD;
  };
  var isLightGrey = (data, at) => data[at + 1] > HALF && isGrey(data, at);
  function groundUnder(element) {
    let [light, uncovered] = [0, 1];
    for (let at = element; at && uncovered > 0.01; at = at.parentElement) {
      const { backgroundColor, backgroundImage } = getComputedStyle(at);
      const solid = gradientColors(backgroundImage).filter((color) => !isFaint(color));
      if (backgroundImage.includes("url(") || new Set(solid.map(isLight)).size > 1) return null;
      const [, green, , alpha] = channelsOf(solid[0] ?? backgroundColor);
      const share = solid[0] ? uncovered : uncovered * alpha / 255;
      light += green * share;
      uncovered -= share;
    }
    return light + uncovered * 255 > HALF ? "light" : "dark";
  }
  function isInLines(canvas) {
    const scale = Math.min(1, LONGEST_LOOK_PX / Math.max(canvas.clientWidth, canvas.clientHeight));
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map((side) => Math.max(1, Math.round(side * scale)));
    const context = new OffscreenCanvas(width, height).getContext("2d");
    context.drawImage(canvas, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    let above = new Uint16Array(width);
    let [drawn, colored] = [0, 0];
    for (let y = 0; y < height; y++) {
      const row = new Uint16Array(width);
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (data[at + 3] <= HALF) continue;
        drawn++;
        if (!isGrey(data, at)) colored++;
        row[x] = 1 + (x === 0 ? 0 : Math.min(row[x - 1], above[x], above[x - 1]));
        if (row[x] > LINE_PX2 * scale) return false;
      }
      above = row;
    }
    return colored <= drawn * 0.02;
  }
  function lightSpots(canvas) {
    const pixels = sampleOf(canvas);
    if (!pixels) return [];
    const data = new Uint8ClampedArray(pixels.buffer);
    return [...pixels.keys()].filter((spot) => data[spot * 4 + 3] > HALF && isLightGrey(data, spot * 4));
  }
  function stillShows({ width, height, light }, canvas) {
    const now2 = new Set(lightSpots(canvas));
    if (now2.size > light.length * 2) return false;
    const scales = [{ x: 1, y: 1 }, { x: width / canvas.width, y: height / canvas.height }];
    return scales.some(({ x, y }) => {
      const found = light.filter((spot) => now2.has(Math.round(Math.floor(spot / SAMPLE_SIDE) * y) * SAMPLE_SIDE + Math.round(spot % SAMPLE_SIDE * x)));
      return found.length > light.length / 2;
    });
  }
  var PSEUDO = ["::before", "::after"];
  var hasGround = ({ backgroundColor, backgroundImage }) => backgroundImage.includes("url(") || [...gradientColors(backgroundImage), backgroundColor].some((color) => !isFaint(color));
  var hasPseudoGround = (element) => PSEUDO.some((pseudo) => {
    const style = getComputedStyle(element, pseudo);
    return /^["']/.test(style.content) && hasGround(style);
  });
  function isCovered(canvas) {
    const rect = canvas.getBoundingClientRect();
    let area = 0;
    for (const element of [document.documentElement, ...bodyElements()]) {
      if (element.contains(canvas)) {
        if (getComputedStyle(element).filter.includes("invert") || element !== canvas && hasPseudoGround(element)) return true;
        continue;
      }
      const [width, height] = sharedSize(element.getBoundingClientRect(), rect);
      if (width <= 0 || height <= 0) continue;
      if (element.matches("img, video") || element instanceof HTMLCanvasElement && (sampleOf(element)?.filter(Boolean).length ?? 0) > SAMPLE_SIDE ** 2 / 2) return true;
      if (isSeen(element) && (element.matches("svg, iframe, embed, object") || hasGround(getComputedStyle(element)) || hasPseudoGround(element))) area += width * height;
    }
    return area > rect.width * rect.height * 0.1 || lettersOver(rect) > 40;
  }
  function lettersOver(rect) {
    let letters = 0;
    for (const { node, range } of seenTexts()) {
      const [width, height] = sharedSize(range.getBoundingClientRect(), rect);
      if (width > 0 && height > 0) letters += node.data.trim().length;
    }
    return letters;
  }
  function drawDark(drawing, shown, changes) {
    const { canvas } = drawing;
    const { color, mixBlendMode } = getComputedStyle(canvas);
    if (canvas.clientWidth === 0 || isLight(color) || ["difference", "exclusion"].includes(mixBlendMode) || groundUnder(canvas) !== "light") return;
    if (isCovered(canvas) || !stillShows(drawing, shown)) return;
    const context = shown.getContext("2d");
    if (!context) return;
    const read = () => {
      const image2 = context.getImageData(0, 0, shown.width, shown.height);
      return { image: image2, pixels: new Uint32Array(image2.data.buffer) };
    };
    const { image, pixels } = read();
    const lines = /* @__PURE__ */ new Map();
    for (const [at, pixel2] of pixels.entries()) if (image.data[at * 4 + 3] > 0 && isLightGrey(image.data, at * 4)) lines.set(at, pixel2);
    for (const [at, pixel2] of lines) pixels[at] = pixel2 ^ 16777215;
    context.putImageData(image, 0, 0);
    const written2 = read().pixels;
    changes.add(() => {
      const now2 = read();
      for (const [at, pixel2] of lines) if (now2.pixels[at] === written2[at]) now2.pixels[at] = pixel2;
      context.putImageData(now2.image, 0, 0);
    });
  }
  var LightLines = class {
    #drawings;
    #transitions;
    #light = [];
    constructor(drawings, transitions) {
      this.#drawings = drawings;
      this.#transitions = transitions;
    }
    /** Looks through the drawings as they are on the screen. */
    note() {
      this.#light = [];
      for (const canvas of this.#drawings.canvases)
        tried(() => {
          const { width, height } = canvas;
          if (groundUnder(canvas) === "dark" && isInLines(canvas)) this.#light.push({ canvas, width, height, light: lightSpots(canvas) });
        });
    }
    /** From now on they are drawn dark while the page has the paper's colours. */
    darkenOnPaper(changes) {
      changes.sheet("@media print{html{scrollbar-width:none!important}}");
      if (this.#light.length === 0) return;
      const darkened = new Changes();
      changes.add(() => darkened.undo());
      const lighten = () => darkened.undo();
      changes.listen(window, "afterprint", lighten);
      changes.listen(matchMedia("print"), "change", ({ target }) => {
        const isPaper = target instanceof MediaQueryList && target.matches;
        if (isPaper || isAppleBrowser()) lighten();
        if (!isPaper) return;
        tried(() => this.#transitions.settleColors());
        for (const drawing of this.#light) tried(() => drawDark(drawing, this.#drawings.shownOn(drawing.canvas), darkened));
      });
    }
  };

  // packages/server-sdk/src/frame/client/page/page-height.ts
  var TELL_AFTER_MS = 200;
  function tellPageHeight(Observer, isHeld) {
    let timer;
    let told = 0;
    const tell = () => {
      timer = void 0;
      const height = isHeld() ? told : pageHeight();
      if (height === told) return;
      told = height;
      post({ __frame_page_height: height });
    };
    const soon = () => void (timer ??= setTimeout(tell, TELL_AFTER_MS));
    const sizes = new Observer(soon);
    const parts2 = new MutationObserver(soon);
    sizes.observe(document.documentElement);
    void parsed.then(() => {
      if (!document.body) return;
      sizes.observe(document.body);
      parts2.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open"] });
    });
    addEventListener("resize", soon);
    addEventListener("load", soon, { capture: true });
  }

  // packages/server-sdk/src/frame/client/page/safari-grids.ts
  var SafariGrids = class {
    /** The width and the tracks each grid had when it was last laid out. */
    #seen = /* @__PURE__ */ new WeakMap();
    #hasMoved = false;
    /** Lays the text out anew when a grid is not as it was. `after`: the window has its size again, if there was a print. */
    refresh(after = false) {
      if (!isAppleBrowser() || innerWidth === 0 || after && !this.#hasMoved) return;
      const elements = bodyElements();
      if (!after && elements.some(hasColumns)) return;
      const grids = elements.filter((element) => getComputedStyle(element).display.includes("grid"));
      const state = (grid) => `${grid.clientWidth} ${getComputedStyle(grid).gridTemplateColumns}`;
      if (grids.every((grid) => this.#seen.get(grid) === state(grid))) return;
      this.#hasMoved = true;
      const relayout = new Changes();
      relayout.sheet("*{text-orientation:sideways!important}");
      void document.body.offsetHeight;
      relayout.undo();
      for (const grid of grids) this.#seen.set(grid, state(grid));
    }
    /** The medium has changed: every grid may be another. */
    forget() {
      this.#seen = /* @__PURE__ */ new WeakMap();
    }
  };

  // packages/server-sdk/src/frame/client/page/transition-log.ts
  var now = () => Number(document.timeline?.currentTime ?? 0);
  var MOVES = ["transform", "translate", "rotate", "scale", "zoom", "height", "width", "margin", "padding", "inset", "gap", "flex", "grid", "font", "spacing", "aspect", "column-count", "indent", "clamp"];
  var SIDES = /* @__PURE__ */ new Set(["top", "right", "bottom", "left"]);
  var moves = (property) => SIDES.has(property) || MOVES.some((name) => property.includes(name));
  var isColor = (property) => /color|fill|stroke|shadow/.test(property);
  var targetOf2 = (animation) => animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
  var durationOf = (animation) => Number(animation.effect?.getComputedTiming().duration);
  var END_ROUNDS = 20;
  var SETTLE_ROUNDS = 8;
  var TransitionLog = class {
    /** When each transition of an element ended; Infinity while it runs. */
    #ended = /* @__PURE__ */ new WeakMap();
    /** When pictures finished loading, and what fades in because one has. */
    #loaded = /* @__PURE__ */ new WeakMap();
    #pictureFades = /* @__PURE__ */ new WeakSet();
    /** Long movements that were on their way when a pass began. */
    #underWay = /* @__PURE__ */ new WeakSet();
    /** When the layout was last changed by the window or by a print. */
    #laidOut = -Infinity;
    #passStarted = 0;
    #watched;
    /** `watched`: the elements the page waits for to come into view. `isIdle`: the page is not laid out for paper. */
    constructor(watched, isIdle) {
      this.#watched = watched;
      addEventListener("load", ({ target }) => target && this.#loaded.set(target, now()), true);
      const onRun = ({ target, propertyName }) => {
        if (!(target instanceof Element) || !isIdle() || now() - this.#laidOut <= 300) return;
        if (this.#hasJustLoaded(target)) this.#pictureFades.add(target);
        const times = this.#ended.get(target) ?? /* @__PURE__ */ new Map();
        this.#ended.set(target, times.set(propertyName, Infinity));
      };
      const onEnd = ({ target, propertyName }) => {
        const times = target && this.#ended.get(target);
        if (times && times.get(propertyName) === Infinity) times.set(propertyName, now());
      };
      addEventListener("transitionrun", onRun, true);
      addEventListener("transitionend", onEnd, true);
      addEventListener("transitioncancel", onEnd, true);
    }
    /** The layout changes now: a transition that starts with it is no movement of the page's own. */
    noteLayout() {
      this.#laidOut = now();
    }
    /** The page is about to be laid out for paper. */
    startPass() {
      this.#passStarted = now();
      for (const animation of document.getAnimations?.() ?? []) {
        const isLong = Number(animation.effect?.getComputedTiming().endTime) > 1e3;
        if (animation instanceof CSSTransition && isLong && Number(animation.currentTime) > 200) this.#underWay.add(animation);
      }
    }
    /** A long movement of the page itself, which goes on. */
    isSlow(animation) {
      if (this.#underWay.has(animation)) return true;
      return animation instanceof CSSTransition && !mentions(animation.transitionProperty, "color", "fill", "shadow") && durationOf(animation) > 2e3;
    }
    /** Ends the transitions that move or fade something because of the layout, so that the page can be measured. */
    settle() {
      for (let round = 0; round < SETTLE_ROUNDS; round++) {
        const running = [document, ...shadowRoots()].flatMap((root) => root.getAnimations?.() ?? []).filter((animation) => animation instanceof CSSTransition);
        const ours = running.filter((animation) => !this.isSlow(animation) && animation.playbackRate !== 0);
        const fading = new Set(ours.filter(({ transitionProperty }) => transitionProperty === "opacity").map(targetOf2));
        const due = ours.filter((transition) => {
          const target = targetOf2(transition);
          if (this.#startedByPage(transition)) return target !== null && fading.has(target) && this.#watched.has(target);
          return fading.has(target) || moves(transition.transitionProperty);
        });
        if (due.length === 0) return;
        for (const transition of due) transition.finish();
      }
    }
    /** Ends the page's changes of colour. */
    settleColors() {
      for (let round = 0; round < END_ROUNDS; round++) {
        const due = (document.getAnimations?.() ?? []).filter((animation) => animation instanceof CSSTransition && !this.isSlow(animation) && isColor(animation.transitionProperty));
        if (due.length === 0) return;
        for (const animation of due) animation.finish();
      }
    }
    /** Ends the transitions in an element, so that a style just written counts. */
    settleIn(element) {
      for (const animation of element.getAnimations?.({ subtree: true }) ?? []) if (animation instanceof CSSTransition && !this.isSlow(animation)) animation.finish();
    }
    #startedByPage(transition) {
      const target = targetOf2(transition);
      if (target && this.#pictureFades.has(target)) return false;
      const ended = target ? this.#ended.get(target)?.get(transition.transitionProperty) : void 0;
      if (ended !== void 0 && ended > this.#passStarted - 300) return true;
      const { startTime, currentTime } = transition;
      const startsNow = startTime === null || Number(currentTime) < 1 || Math.abs(Number(startTime) - this.#laidOut) < 100;
      return !startsNow && durationOf(transition) > 1e3;
    }
    #hasJustLoaded(target) {
      return [target, ...target.querySelectorAll("img")].some((picture) => now() - (this.#loaded.get(picture) ?? -Infinity) < 1e3);
    }
  };

  // packages/server-sdk/src/frame/client/page/print-pass.ts
  function followWatched() {
    const classes = /* @__PURE__ */ new WeakMap();
    if (typeof IntersectionObserver !== "function") return classes;
    const { observe } = IntersectionObserver.prototype;
    IntersectionObserver.prototype.observe = function(target) {
      observe.call(this, target);
      if (classes.has(target)) return;
      const note2 = () => void classes.set(target, target.classList.value);
      note2();
      queueMicrotask(note2);
    };
    return classes;
  }
  function followTouched() {
    const touched = /* @__PURE__ */ new WeakSet();
    function onTouch(event) {
      for (const target of event.composedPath()) touched.add(target);
    }
    addEventListener("click", onTouch, { capture: true, passive: true });
    addEventListener("input", onTouch, { capture: true, passive: true });
    addEventListener("keydown", onTouch, { capture: true, passive: true });
    return touched;
  }
  var RESIZE_AHEAD_MS = 1e3;
  function followHeight(Observer) {
    let [height, before, changedAt] = [innerHeight, innerHeight, -Infinity];
    const isRecent = () => performance.now() - changedAt < RESIZE_AHEAD_MS;
    const update = () => {
      if (innerHeight === height) return;
      if (!isRecent()) before = height;
      height = innerHeight;
      changedAt = performance.now();
    };
    addEventListener("resize", update);
    new Observer(update).observe(document.documentElement);
    return () => isRecent() ? before : height;
  }
  function followPrints() {
    const Observer = ResizeObserver;
    const paper = matchMedia("print");
    let isHeld = false;
    const own = new Changes();
    let heardBy = null;
    const isIdle = () => !isHeld && heardBy === null;
    const watched = followWatched();
    const transitions = new TransitionLog(watched, isIdle);
    const grids = new SafariGrids();
    const drawings = new Drawings(() => lightLines.note());
    const lightLines = new LightLines(drawings, transitions);
    const windowHeight = followHeight(Observer);
    const settle = () => {
      transitions.settle();
      grids.refresh();
    };
    const readFor = (height, changes) => {
      readRules(document, { height }, changes);
      settle();
    };
    const inWindow = (height, measure) => {
      const changes = new Changes();
      try {
        readFor(height, changes);
        return measure();
      } finally {
        changes.undo();
        transitions.noteLayout();
        transitions.settle();
      }
    };
    const close = () => {
      if (heardBy === null) return;
      heardBy = null;
      own.undo();
      transitions.noteLayout();
    };
    const open2 = (by) => {
      const height = windowHeight();
      if (!isIdle() || height <= 0) return;
      transitions.startPass();
      const changes = new Changes();
      changes.add(keepPlaces());
      changes.add(keepStyleTexts(documentAndShadows));
      const full = inWindow(height, pageHeight);
      if (!inWindow(full, () => reachesBelow(full))) return changes.undo();
      heardBy = by;
      own.absorb(changes);
      readFor(height, own);
      for (const { style, scrollHeight } of [document.documentElement, document.body]) {
        const { minHeight } = style;
        own.add(() => style.minHeight = minHeight);
        style.minHeight = `${scrollHeight}px`;
      }
      own.listen(window, "pointerdown", close);
    };
    const dark = new Changes();
    const lighten = () => dark.undo();
    addEventListener("beforeprint", () => {
      lighten();
      drawings.keep(true);
      if (!isHeld) {
        lightLines.darkenOnPaper(dark);
        dark.listen(window, "pointerdown", lighten, { capture: true, once: true });
      }
      if (!document.hasFocus() || getSelection()?.isCollapsed !== false) open2("beforeprint");
      drawings.cover();
    });
    addEventListener("afterprint", () => {
      lighten();
      close();
    });
    paper.addEventListener("change", ({ matches }) => {
      if (matches) {
        if (isIdle()) transitions.startPass();
        transitions.settle();
      }
      grids.forget();
      grids.refresh();
      if (matches) {
        drawings.keep(false);
        if (innerHeight !== windowHeight()) open2("medium");
        drawings.cover();
      } else if (heardBy === "medium") close();
    });
    tellPageHeight(Observer, () => !isIdle());
    let width = innerWidth;
    addEventListener("resize", () => {
      if (innerWidth !== width) transitions.noteLayout();
      width = innerWidth;
      grids.refresh(true);
    });
    return {
      history: { watched, touched: followTouched() },
      places: new ScrollPlaces(),
      transitions,
      grids,
      drawings,
      lightLines,
      Observer,
      hold: (isLaidOut) => {
        if (isLaidOut) {
          lighten();
          close();
        } else transitions.noteLayout();
        isHeld = isLaidOut;
      }
    };
  }

  // packages/server-sdk/src/frame/client/page/reading-place.ts
  var TAB_KEY = tab ? `open-artifacts:scroll:${tab}` : "open-artifacts:scroll";
  var LAST_KEY = named.keep === true && boot.id ? `open-artifacts:last-scroll:${boot.id}` : null;
  var SAVE_MS = 150;
  var SETTLE_MS = 3e4;
  var MAX_MARKS = 3;
  var ROWS = 8;
  var WORDS_KEPT = 120;
  var WORDS_LEAST = 12;
  var TOO_MANY = 5e3;
  var TEXT_BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,tr,dt,dd,figcaption,summary";
  var isRoot = (el) => el === document.body || el === document.documentElement;
  var isPicture = (el) => el.localName === "img";
  function wordsNumber(el) {
    const address = el.getAttribute("src");
    let text = address ? address.slice(-WORDS_KEPT) : "";
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (text.length < WORDS_KEPT * 5 && nodes.nextNode()) text += nodes.currentNode.nodeValue ?? "";
    const words = text.slice(0, WORDS_KEPT * 5).replace(/\s+/g, " ").trim().slice(0, WORDS_KEPT);
    return address || words.length >= WORDS_LEAST ? hash(words) || 1 : 0;
  }
  function pinned(el) {
    for (let at = el; at && !isRoot(at); at = at.parentElement) {
      const { position } = getComputedStyle(at);
      if (position === "fixed" || position === "sticky") return true;
    }
    return false;
  }
  function inScrolledBox(el) {
    for (let box = el.parentElement; box && !isRoot(box); box = box.parentElement) if (box.scrollTop) return true;
    return false;
  }
  function shownAt(x, y) {
    const front = document.elementsFromPoint(x, y).find((el) => !pinned(el));
    if (!front || isRoot(front)) return null;
    const block = front.closest(TEXT_BLOCKS);
    if (block && wordsNumber(block)) return block;
    const saysSomething = (el) => isPicture(el) || el === block || Array.prototype.some.call(el.childNodes, (node) => node.nodeType === Node.TEXT_NODE && !!node.nodeValue?.trim());
    for (let el = front; el && !isRoot(el); el = el.parentElement) if (saysSomething(el)) return el;
    return front.getBoundingClientRect().height <= innerHeight * 2 ? front : null;
  }
  function marksOnScreen() {
    const seen = /* @__PURE__ */ new Set();
    const marks = [];
    if (!innerWidth || !innerHeight) return marks;
    for (let row = 0; row < ROWS; row++) {
      for (const column of [2, 4]) {
        const el = shownAt(innerWidth / column, innerHeight * row / ROWS + 1);
        if (!el || seen.has(el) || inScrolledBox(el)) continue;
        seen.add(el);
        const words = wordsNumber(el);
        const tag = el.tagName;
        if (words && marks.some((mark) => mark.words === words && mark.tag === tag)) continue;
        const path = pathTo(el);
        if (!words && !path) continue;
        const alike = document.getElementsByTagName(tag);
        marks.push({ words, top: Math.round(el.getBoundingClientRect().top), tag, nth: Array.prototype.indexOf.call(alike, el), of: alike.length, ...path ? { path } : {} });
      }
    }
    const doubt = (mark) => (mark.words ? 0 : 4) + (mark.top < 0 ? 1 : 0) + (mark.tag === "IMG" ? 1 : 0);
    return marks.sort((a, b) => doubt(a) - doubt(b)).slice(0, MAX_MARKS);
  }
  function withWords(alike, words) {
    if (!words || alike.length >= TOO_MANY) return void 0;
    let only;
    for (const el of alike) {
      if (wordsNumber(el) !== words) continue;
      if (only && !only.contains(el)) return null;
      only = el;
    }
    return only;
  }
  function topAt(el, mark) {
    if (!el) return null;
    const pictures = isPicture(el) ? [el] : [...el.getElementsByTagName("img")];
    for (const picture of pictures) picture.loading = "eager";
    const box = el.getBoundingClientRect();
    if (!box.height && !isPicture(el) || el.checkVisibility?.() === false || pinned(el) || inScrolledBox(el)) return null;
    return Math.max(0, Math.round(box.top + scrollY - mark.top));
  }
  function topFor(marks) {
    let counted = null;
    let guessed = null;
    for (const mark of marks) {
      if (mark.tag === "IMG" && counted !== null) break;
      const alike = document.getElementsByTagName(mark.tag);
      const same = withWords(alike, mark.words);
      const byId = mark.path && !mark.path.includes(" > ") ? find(mark.path) : null;
      const top = topAt(same ?? byId, mark);
      if (top !== null) return top;
      if (alike.length === mark.of) counted ??= topAt(alike[mark.nth], mark);
      guessed ??= topAt(find(mark.path), mark);
    }
    return counted ?? guessed;
  }
  var isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
  var isMark = (value) => isRecord(value) && [value.words, value.top, value.nth, value.of].every(isFiniteNumber) && typeof value.tag === "string" && (value.path === void 0 || typeof value.path === "string");
  function keptPlace(value) {
    if (!isRecord(value) || typeof value.p !== "string" || !isFiniteNumber(value.y) || value.y < 0) return null;
    const marks = Array.isArray(value.marks) ? value.marks.filter(isMark).slice(0, MAX_MARKS) : [];
    return { p: value.p, y: value.y, ...marks.length ? { marks } : {} };
  }
  function willPush(picture) {
    if (picture.complete) return false;
    const [box] = picture.getClientRects();
    if (!box || box.height || box.top >= innerHeight) return false;
    return picture.loading !== "lazy" || box.bottom >= 0 && box.right >= 0 && box.left < innerWidth;
  }
  function readLast() {
    if (!LAST_KEY) return null;
    try {
      return JSON.parse(window.localStorage.getItem(LAST_KEY) ?? "null");
    } catch {
      return null;
    }
  }
  function storeLast(place2) {
    if (!LAST_KEY) return;
    try {
      window.localStorage.setItem(LAST_KEY, JSON.stringify(place2));
    } catch {
    }
  }
  function keepReadingPlace() {
    let held = null;
    let putAt = 0;
    let layout = null;
    let anchoringWas = "";
    let ownScroll = false;
    let saveTimer;
    let lastTop = 0;
    let lastPlace = null;
    const keep = (place2) => {
      clearTimeout(saveTimer);
      saveTimer = void 0;
      store(TAB_KEY, place2);
      storeLast(place2);
    };
    const save = () => {
      const y = Math.round(scrollY);
      lastPlace = { p: pagePath, y, ...y > 0 ? { marks: marksOnScreen() } : {} };
      keep(lastPlace);
    };
    const saveLeaving = () => {
      if (Math.abs(scrollY - lastTop) < 1) return save();
      const y = Math.round(lastTop);
      const { y: before = 0, marks: known } = lastPlace ?? {};
      const marks = y > 0 ? known?.map((mark) => ({ ...mark, top: mark.top + before - y })) : void 0;
      keep({ p: pagePath, y, ...marks ? { marks } : {} });
    };
    const saveSoon = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, SAVE_MS);
    };
    const unwatch = () => {
      if (!layout) return;
      layout.disconnect();
      layout = null;
      document.documentElement.style.overflowAnchor = anchoringWas;
    };
    const letGo = () => {
      held = null;
      unwatch();
    };
    const watchLayout = () => {
      if (layout) return;
      const root = document.documentElement;
      anchoringWas = root.style.overflowAnchor;
      root.style.overflowAnchor = "none";
      layout = new ResizeObserver(putRight);
      layout.observe(root);
      for (const part of document.body?.children ?? []) layout.observe(part);
      for (const picture of document.images) if (!picture.complete) layout.observe(picture);
    };
    const put = () => {
      putAt = scrollY;
      if (!held) return;
      if (!innerHeight) return;
      const marked = topFor(held.marks ?? []);
      const top = marked ?? held.y;
      if (Math.round(scrollY) !== top) scrollWindowTo(top);
      ownScroll ||= scrollY !== putAt;
      putAt = scrollY;
      held = { ...held, y: top };
      store(TAB_KEY, held);
      if (marked === null && putAt < top - 1 || [...document.images].some(willPush)) watchLayout();
      else unwatch();
    };
    function putRight() {
      if (held && Math.abs(scrollY - putAt) < 1 && performance.now() < SETTLE_MS) put();
      else letGo();
    }
    addEventListener(
      "scroll",
      () => {
        if (ownScroll) {
          ownScroll = false;
          return;
        }
        lastTop = scrollY;
        letGo();
        saveSoon();
      },
      { passive: true }
    );
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, letGo, { capture: true, passive: true });
    addEventListener("pagehide", () => {
      if (saveTimer !== void 0) saveLeaving();
    });
    void parsed.then(() => {
      const here = keptPlace(readStored(TAB_KEY));
      const kept = here ?? keptPlace(readLast());
      if (!kept || kept.p !== pagePath) {
        store(TAB_KEY, { p: pagePath, y: 0 });
        return;
      }
      if (hasFragment()) return;
      if (!here) store(TAB_KEY, kept);
      held = kept;
      put();
      if (!innerHeight) addEventListener("resize", put, { once: true });
      void loaded.then(putRight);
    });
    const follow2 = (ev) => {
      if (ev.key !== TAB_KEY || document.readyState === "loading" || hasFragment()) return;
      const place2 = keptPlace(readStored(TAB_KEY));
      if (place2?.p !== pagePath) return;
      held = place2;
      put();
    };
    addEventListener("storage", follow2);
    void inFront.then(() => setTimeout(() => removeEventListener("storage", follow2), 2 * SAVE_MS));
    let arrivals;
    document.addEventListener(
      "load",
      () => {
        clearTimeout(arrivals);
        arrivals = setTimeout(() => {
          const kept = keptPlace(readStored(TAB_KEY));
          if (kept?.y && !layout && innerHeight && saveTimer === void 0 && Math.abs(kept.y - scrollY) < 1) save();
        }, SAVE_MS);
      },
      true
    );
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

  // packages/server-sdk/src/frame/client/page/safari-focus.ts
  var LEAVING_KEYS = ["Tab", "Escape", "F6"];
  var LEFT_BY_KEY_MS = 1500;
  var LEFT_BY_MOUSE_MS = 5e3;
  var SYSTEM_KEY_MS = 500;
  function isSafari27OnMac() {
    const { userAgent, vendor } = navigator;
    const version2 = Number.parseInt(userAgent.split("Version/")[1] ?? "", 10);
    if (!(version2 >= 27) || !vendor.startsWith("Apple")) return false;
    return !CSS.supports("-webkit-touch-callout", "default");
  }
  var passing = /* @__PURE__ */ new WeakSet();
  function passThrough(doc) {
    const Sheet = doc.defaultView?.CSSStyleSheet;
    if (!Sheet) return;
    const host = doc.createElement("span");
    passing.add(host);
    const inside = host.attachShadow({ mode: "closed" });
    const sheet = new Sheet();
    sheet.replaceSync(":host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; opacity: 0 !important }");
    inside.adoptedStyleSheets = [sheet];
    const radio = () => {
      const input = doc.createElement("input");
      input.type = "radio";
      inside.append(input);
      return input;
    };
    const from = radio();
    const to = radio();
    to.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const dialogs = doc.querySelectorAll("dialog:modal");
      (dialogs[dialogs.length - 1] ?? doc.documentElement).prepend(host);
      const box = to.getBoundingClientRect();
      const shows = inside.elementsFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2).includes(to);
      const down = { keyIdentifier: "Down" };
      if (shows) from.dispatchEvent(new KeyboardEvent("keydown", down));
      host.remove();
    }, { once: true });
    to.click();
  }
  function watch2(win) {
    const doc = win.document;
    let bodyFocused = doc.body?.matches(":focus") ?? false;
    let lastKey = null;
    let lastInput = null;
    const letGo = () => {
      if (doc.body && doc.activeElement === doc.body && !bodyFocused && !doc.hasFocus()) passThrough(doc);
    };
    const windowAside = (at) => {
      if (doc.hidden || doc.body?.matches(":window-inactive")) return true;
      return lastKey !== null && lastKey.metaKey && !lastKey.defaultPrevented && at - lastKey.timeStamp < SYSTEM_KEY_MS;
    };
    const personLeft = (at) => {
      if (!lastInput) return false;
      const { ev, leaves, within } = lastInput;
      const used = "metaKey" in ev && ev.metaKey === true && ev.type === "keydown" && ev.defaultPrevented;
      return (leaves || used) && at - ev.timeStamp < within;
    };
    for (const type of ["focus", "focusin"]) {
      win.addEventListener(type, (ev) => {
        if (ev.target && passing.has(ev.target)) {
          ev.stopImmediatePropagation();
          ev.target.remove();
          return;
        }
        lastKey = lastInput = null;
        if (ev.target === doc.body) bodyFocused = true;
      }, true);
    }
    win.addEventListener("focusout", (ev) => {
      lastKey = null;
      if (ev.target === doc.body) bodyFocused = false;
    }, true);
    win.addEventListener("keydown", (ev) => {
      lastKey = ev;
      if (ev.isTrusted) lastInput = { ev, leaves: LEAVING_KEYS.includes(ev.key), within: LEFT_BY_KEY_MS };
    }, true);
    for (const type of ["mouseover", "mouseout"]) {
      win.addEventListener(type, (ev) => {
        if (ev.isTrusted) lastInput = { ev, leaves: type === "mouseout" && ev.relatedTarget === null, within: LEFT_BY_MOUSE_MS };
      }, true);
    }
    win.addEventListener("blur", (ev) => {
      if (!ev.isTrusted || !doc.body || windowAside(ev.timeStamp)) return;
      if (personLeft(ev.timeStamp)) letGo();
      else setTimeout(letGo, 0);
    });
  }
  function letGoOfFocusInSafari() {
    if (!isSafari27OnMac()) return;
    const enter = (win) => {
      if (win.parent !== win) watch2(win);
      const inner = (at) => {
        const frame = at && "contentDocument" in at ? at : null;
        const view = frame?.localName === "iframe" ? frame.contentDocument?.defaultView : null;
        if (view) enter(view);
      };
      win.document.addEventListener("load", (ev) => inner(ev.target), true);
      for (const frame of win.document.querySelectorAll("iframe")) inner(frame);
    };
    enter(window);
  }

  // packages/server-sdk/src/frame/client/page/safari-observers.ts
  function stopObserversOnLeave() {
    if (!("GestureEvent" in window)) return;
    const gone = new AbortController();
    const started = /* @__PURE__ */ new WeakSet();
    const { observe } = MutationObserver.prototype;
    MutationObserver.prototype.observe = function(...what) {
      if (gone.signal.aborted) return;
      observe.apply(this, what);
      if (started.has(this)) return;
      started.add(this);
      const observer = new WeakRef(this);
      gone.signal.addEventListener("abort", () => observer.deref()?.disconnect(), { once: true });
    };
    window.addEventListener("pagehide", (ev) => {
      if (!ev.persisted) window.addEventListener("unload", () => gone.abort(), { once: true });
    });
  }

  // packages/server-sdk/src/frame/client/page/scroller-stops.ts
  var SOONEST_MS = 250;
  var REST_PER_LOOK = 20;
  function unhurried(look) {
    let waiting2 = false;
    let rest = SOONEST_MS;
    return () => {
      if (waiting2) return;
      waiting2 = true;
      setTimeout(() => {
        waiting2 = false;
        const from = Date.now();
        look();
        rest = Math.max(SOONEST_MS, REST_PER_LOOK * (Date.now() - from));
      }, rest);
    };
  }
  function stopAtScrollers(focusable, scrolls2) {
    if (!navigator.vendor.startsWith("Apple")) return;
    const ours = /* @__PURE__ */ new Set();
    const inTheWay = (box) => [...box.querySelectorAll(focusable)].some((el) => !ours.has(el) && !el.getAttribute("tabindex")?.startsWith("-"));
    const wanted = (el) => {
      if (!ours.has(el) && el.matches(focusable)) return false;
      return scrolls2(el) && !el.closest("[contenteditable]:not([contenteditable=false])") && !inTheWay(el);
    };
    const letGo = (box) => {
      box.removeAttribute("tabindex");
      ours.delete(box);
    };
    const look = () => {
      for (const el of document.body?.getElementsByTagName("*") ?? []) {
        const stop2 = wanted(el);
        if (stop2 && !ours.has(el)) {
          el.setAttribute("tabindex", "0");
          ours.add(el);
        }
        if (!stop2 && ours.has(el) && el !== document.activeElement) letGo(el);
      }
      for (const box of ours) if (!box.isConnected) letGo(box);
      changes.takeRecords();
    };
    const later = unhurried(look);
    const changes = new MutationObserver((records) => {
      for (const { attributeName, target } of records) if (attributeName === "tabindex") ours.delete(target);
      later();
    });
    changes.observe(document, { subtree: true, childList: true, attributeFilter: ["class", "hidden", "open", "style", "tabindex"] });
    new ResizeObserver(later).observe(document.documentElement);
    document.addEventListener("load", later, true);
    void document.fonts?.ready.then(later, () => {
    });
    later();
  }

  // packages/server-sdk/src/frame/client/page/selection.ts
  var NO_COMMENTS = "[data-uncommentable],[data-comment-pass]";
  function elementAround(range) {
    const at = range.commonAncestorContainer;
    return at instanceof Element ? at : at.parentElement;
  }
  function wordsRange(typesIn2) {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || document.designMode === "on") return null;
    const range = selection.getRangeAt(0);
    const around2 = elementAround(range);
    const focused = document.activeElement;
    if (!around2 || around2.closest(NO_COMMENTS) || typesIn2(around2) || focused && (focused.localName === "iframe" || typesIn2(focused))) return null;
    return range.toString().trim() === "" ? null : range;
  }
  function showsAt(range, x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || el.checkVisibility?.({ opacityProperty: true }) === false) return false;
    return [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && range.intersectsNode(node));
  }
  function shownBoxes(range) {
    return [...range.getClientRects()].flatMap((box) => {
      const left = Math.max(box.left, 0);
      const cut = new DOMRect(left, box.top, Math.min(box.right, innerWidth) - left, box.height);
      const middle = cut.y + cut.height / 2;
      const inWindow = cut.width > 0 && middle >= 0 && middle < innerHeight;
      return inWindow && [cut.left + 1, cut.right - 1].some((x) => showsAt(range, x, middle)) ? [cut] : [];
    });
  }
  function grow(box, other) {
    const { right, bottom } = box;
    box.x = Math.min(box.x, other.x);
    box.y = Math.min(box.y, other.y);
    box.width = Math.max(right, other.right) - box.x;
    box.height = Math.max(bottom, other.bottom) - box.y;
  }
  function placeOfWords(range) {
    const [first, ...others] = shownBoxes(range);
    if (!first) return null;
    const line = DOMRect.fromRect(first);
    let end = first.bottom;
    for (const box of others) {
      end = Math.max(end, box.bottom);
      if (box.top < first.bottom && box.bottom > first.top) grow(line, box);
    }
    return { x: Math.round(line.x), y: Math.round(line.y), w: Math.round(line.width), end: Math.round(end) };
  }

  // packages/server-sdk/src/frame/client/page/selected-text.ts
  var SETTLED_MS = 250;
  function selects(ev) {
    if (ev.shiftKey) return ev.key.startsWith("Arrow") || ev.key.startsWith("Page") || ev.key === "Home" || ev.key === "End";
    return (ev.metaKey || ev.ctrlKey) && (ev.key.toLowerCase() === "a" || ev.code === "KeyA");
  }
  var selectionEnds = () => {
    const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = getSelection() ?? {};
    return [anchorNode, anchorOffset, focusNode, focusOffset];
  };
  var sameEnds = (a) => a !== null && selectionEnds().every((end, i) => end === a[i]);
  function offerSelectedText(typesIn2) {
    let asked = false;
    let listening = false;
    let told = "null";
    let settling;
    let theirs = null;
    let before = null;
    let pressing = false;
    const tell = (place2) => {
      const now2 = JSON.stringify(place2);
      if (!asked || now2 === told) return;
      told = now2;
      post({ __frame_selected: place2 });
    };
    const look = () => {
      if (!asked || pressing || settling !== void 0) return;
      const range = sameEnds(theirs) && document.hasFocus() ? wordsRange(typesIn2) : null;
      tell(range && placeOfWords(range));
    };
    const lookSoon = () => {
      tell(null);
      clearTimeout(settling);
      settling = setTimeout(() => {
        settling = void 0;
        look();
      }, SETTLED_MS);
    };
    const forget = () => {
      theirs = before = null;
      pressing = false;
      tell(null);
    };
    const finish = () => {
      if (before !== null && !sameEnds(before)) theirs = selectionEnds();
      before = null;
    };
    const listen = () => {
      const quietly = { capture: true, passive: true };
      addEventListener("pointerdown", (ev) => {
        if (!ev.isTrusted || ev.button !== 0 || ev.pointerType === "touch") return forget();
        pressing = true;
        before = selectionEnds();
        tell(null);
      }, quietly);
      addEventListener("pointerup", () => {
        finish();
        pressing = false;
        lookSoon();
      }, quietly);
      addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") forget();
        else if (ev.isTrusted && !pressing && selects(ev)) before ??= selectionEnds();
      }, quietly);
      addEventListener("keyup", () => {
        if (pressing) return;
        finish();
        requestAnimationFrame(look);
      }, quietly);
      for (const type of ["pointercancel", "contextmenu", "pagehide"]) addEventListener(type, forget, quietly);
      for (const type of ["scroll", "resize"]) addEventListener(type, lookSoon, quietly);
      for (const type of ["blur", "focus"]) addEventListener(type, lookSoon);
      document.addEventListener("selectionchange", lookSoon);
      for (const type of ["transitionend", "animationend"]) addEventListener(type, look, quietly);
    };
    fromShell.set("__frame_selected_ask", (m) => {
      if (typeof m.__frame_selected_ask !== "boolean") return;
      asked = m.__frame_selected_ask;
      told = "null";
      forget();
      if (!asked || listening) return;
      listening = true;
      listen();
    });
  }

  // packages/server-sdk/src/frame/client/page/shown-part.ts
  var SHOWN = "data-shown-part";
  var GIVES_WAY = "data-shown-way";
  var CELL_HEIGHT = "--shown-cell-height";
  var WAYS = {
    /** Hidden by the page's own rules, or a row or grid that has one cell left. */
    block: "display: block",
    /** Pinned while the page scrolls. */
    unpinned: "position: relative; inset: auto; max-height: none",
    /** Set to one side, next to something that is out of sight now. */
    centered: "margin-inline: auto",
    /** Took what its row had left. */
    wide: "width: auto",
    /** Taller in its row than what it holds. */
    tall: `box-sizing: border-box; height: var(${CELL_HEIGHT}); min-height: min-content`
  };
  var AROUND = `:has([${SHOWN}])`;
  var BESIDE = `:not([${SHOWN}], ${AROUND})`;
  var important = (rules) => rules.replace(/;|$/g, " !important;");
  var SHOWN_PART_CSS = [
    `${AROUND} > ${BESIDE}:not(dialog, [popover], svg) { ${important("display: none")} }`,
    `${AROUND} > svg${BESIDE} { ${important("position: absolute; width: 0; height: 0")} }`,
    `${AROUND}:not(svg, svg *) { ${important("height: auto; min-height: 0; max-height: none; overflow: visible")} }`,
    ...Object.entries(WAYS).map(([way, rules]) => `[${GIVES_WAY}~="${way}"] { ${important(rules)} }`)
  ].join("\n");
  var PART_WAIT_MS = 1e3;
  var PART_LAST_WAIT_MS = 3e3;
  var namesIn = (fragment) => /^(?:$|\/|comment-)/.test(fragment) ? [] : fragmentIds(fragment);
  function elementNamed(name) {
    const el = document.getElementById(name) ?? document.getElementsByName(name)[0] ?? null;
    return el?.matches("a:empty, span:empty") ? el.parentElement : el;
  }
  var H1_TO_H6 = "h1, h2, h3, h4, h5, h6";
  function headingLevel(el) {
    const heading = el.matches(H1_TO_H6) ? el : el.querySelector(H1_TO_H6);
    return heading ? Number(heading.localName.slice(1)) : 7;
  }
  function partOf(named3) {
    if (!named3.matches(H1_TO_H6)) return [named3];
    const level = headingLevel(named3);
    const part = [named3];
    let after = named3.nextElementSibling;
    while (after && headingLevel(after) > level) {
      part.push(after);
      after = after.nextElementSibling;
    }
    if (after) return part;
    const around2 = named3.closest("section, article");
    return around2 && around2.querySelector(H1_TO_H6) === named3 ? [around2] : part;
  }
  function somethingLeadsTo(names) {
    const values = names.flatMap((name) => [name, `#${name}`, `#/${name}`]).map((value) => CSS.escape(value));
    const attributes = ["href", ...["tab", "view", "page", "route", "section", "target"].map((key) => `data-${key}`)];
    const leading = attributes.flatMap((attribute) => values.map((value) => `[${attribute}="${value}"]`));
    return document.querySelector(`:is(a, button, [role="tab"]):is(${leading.join()})`) !== null;
  }
  function isPlaced(el) {
    const style = getComputedStyle(el);
    const some = (values, test) => values.split(" ").some((value) => test(parseFloat(value)));
    if (style.position === "absolute" || style.position === "fixed") return true;
    if (style.position === "relative" && some(style.left, (px2) => px2 !== 0 && !Number.isNaN(px2))) return true;
    if (some(`${style.marginLeft} ${style.marginRight}`, (px2) => px2 < 0)) return true;
    if (!new DOMMatrixReadOnly(style.transform).isIdentity || some(style.translate, (by) => Math.abs(by) > 0) || some(style.scale, (by) => Math.abs(by - 1) > 0)) return true;
    if (el.style?.transform.includes("scale")) return true;
    return el.parentElement !== null && el.parentElement.clientWidth > 0 && el.clientWidth > el.parentElement.clientWidth + 1;
  }
  function give(el, ...ways) {
    el.setAttribute(GIVES_WAY, [.../* @__PURE__ */ new Set([...el.getAttribute(GIVES_WAY)?.split(" ") ?? [], ...ways])].join(" "));
  }
  function leaveRow(row, cell) {
    const { display, flexGrow } = getComputedStyle(cell);
    const grew = flexGrow !== "0" && getComputedStyle(row).flexDirection.startsWith("row");
    const height = cell.getBoundingClientRect().height;
    if (cell instanceof HTMLElement) {
      const { style } = cell;
      const [before, priority] = [style.getPropertyValue("align-self"), style.getPropertyPriority("align-self")];
      style.setProperty("align-self", "start", "important");
      const own = cell.getBoundingClientRect().height;
      style.setProperty("align-self", before, priority);
      if (height > own + 1) {
        style.setProperty(CELL_HEIGHT, `${height}px`);
        give(cell, "tall");
      }
    }
    give(row, "block");
    give(cell, "centered", ...grew ? ["wide"] : [], ...display === "inline" ? ["block"] : []);
  }
  var LOPSIDED = 100;
  function clearTheWay(way, alone) {
    for (const el of way) {
      if (el instanceof HTMLDetailsElement) el.open = true;
      if (getComputedStyle(el).display === "none") give(el, "block");
    }
    if (way.some(isPlaced)) return;
    for (const [i, el] of way.entries()) {
      const { display, position, marginLeft, marginRight } = getComputedStyle(el);
      if (position === "sticky") give(el, "unpinned");
      if (Math.abs(parseFloat(marginLeft) - parseFloat(marginRight)) >= LOPSIDED) give(el, "centered");
      const cell = i === 1 && !alone ? void 0 : way[i - 1];
      if (cell && /grid|flex/.test(display)) leaveRow(el, cell);
    }
  }
  function showPart2(fragment, restyle) {
    let wanted = fragment;
    let part = [];
    let touched = [];
    let said = null;
    let waiting2 = null;
    const measure = () => void document.dispatchEvent(new Event("open-artifacts:part"));
    const sizes = new ResizeObserver(measure);
    const say = (found) => {
      if (found === said) return;
      said = found;
      post({ __frame_embed_part: found });
    };
    const show = (next) => {
      const moved = next[0] !== part[0];
      for (const el of touched) {
        el.removeAttribute(SHOWN);
        el.removeAttribute(GIVES_WAY);
        el.style?.removeProperty(CELL_HEIGHT);
      }
      sizes.disconnect();
      part = next;
      const way = [];
      let up = next[0] ?? null;
      while (up && up !== document.documentElement) {
        way.push(up);
        up = up.parentElement;
      }
      touched = [...way, ...next.slice(1)];
      for (const el of next) {
        el.setAttribute(SHOWN, "");
        sizes.observe(el);
      }
      restyle(next.length > 0);
      clearTheWay(way, next.length === 1);
      if (moved && next.length) {
        for (const el of way) scrollBoxTo(el, 0, 0);
        scrollWindowTo(0);
      }
      measure();
    };
    const wait2 = (ms, last) => {
      waiting2 = setTimeout(() => {
        waiting2 = null;
        const names = namesIn(wanted);
        const opens = fragmentIsState(wanted) || somethingLeadsTo(names);
        if (opens || last) say(opens);
        else wait2(PART_LAST_WAIT_MS, true);
      }, ms);
    };
    const look = () => {
      const names = namesIn(wanted);
      let named3 = null;
      for (const name of names) named3 ??= elementNamed(name);
      const whole = named3 === document.body || named3 === document.documentElement;
      const next = named3 && !whole ? partOf(named3) : [];
      if (next.length !== part.length || next.some((el, i) => el !== part[i])) show(next);
      if (!named3 && names.length) {
        if (waiting2 === null) wait2(PART_WAIT_MS, said === false);
        return;
      }
      if (waiting2 !== null) clearTimeout(waiting2);
      waiting2 = null;
      if (named3) say(true);
    };
    new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ["id", "name"] });
    look();
    return (next) => {
      if (next === wanted) return;
      wanted = next;
      if (waiting2 !== null) clearTimeout(waiting2);
      waiting2 = null;
      said = null;
      look();
    };
  }

  // packages/server-sdk/src/frame/client/page/browser-calls.ts
  function goThrough(owner, name, around2) {
    const property = Object.getOwnPropertyDescriptor(owner, name);
    const kind = property?.get ? "get" : "value";
    const browser = property?.[kind];
    if (!property?.configurable || typeof browser !== "function") return;
    const passing2 = new Proxy(browser, { apply: (_, on, args) => around2((...given) => Reflect.apply(browser, on, given), on, args) });
    Object.defineProperty(owner, name, { ...property, [kind]: passing2 });
  }

  // packages/server-sdk/src/frame/client/page/page-around.ts
  function heightAsked(args) {
    const [first, second] = args;
    const top = args.length > 1 ? second : isRecord(first) ? first.top : null;
    return typeof top === "number" && !Number.isNaN(top) ? top : null;
  }
  function movesPageAround(personActs, readsPosition) {
    const point = document.createElement("i");
    Object.assign(point.style, { position: "absolute", left: "0", width: "1px", height: "1px" });
    function show(place2, block) {
      if (typeof place2 !== "number") return place2.scrollIntoView({ block });
      point.style.top = `${place2}px`;
      document.documentElement.append(point);
      point.scrollIntoView({ block });
      point.remove();
    }
    let next = null;
    function take(place2, block) {
      const hasOwnScroll = document.scrollingElement === null || document.scrollingElement.scrollHeight > innerHeight + 1;
      if (hasOwnScroll || !personActs()) return false;
      show(place2, block);
      return true;
    }
    for (const method of ["scroll", "scrollTo"]) {
      goThrough(window, method, (browser, _, args) => {
        browser(...args);
        const height = heightAsked(args);
        if (height === null || height <= 0 && readsPosition()) return;
        const line = Math.min(Math.max(height, 0), innerHeight - 1);
        take(line, line > 0 && line < innerHeight - 1 ? "start" : "nearest");
      });
    }
    const takeToFragment = () => {
      const target = document.querySelector(":target");
      if (target) take(target, "start");
    };
    addEventListener("hashchange", takeToFragment);
    addEventListener("click", (ev) => {
      const [pressed] = ev.composedPath();
      const link = pressed instanceof Element ? pressed.closest('a[href*="#"]') : null;
      if (!link || ev.defaultPrevented || link.pathname + link.search !== location.pathname + location.search || link.origin !== origin) return;
      if (link.hash === "" || link.hash === "#top") take(0, "nearest");
      else if (link.hash === location.hash) takeToFragment();
    });
    const takeToFocus = () => {
      if (next && take(next, "nearest")) next = null;
    };
    document.addEventListener(
      "close",
      () => {
        const { activeElement } = document;
        next = activeElement === document.body ? null : activeElement;
        takeToFocus();
      },
      true
    );
    addEventListener("resize", takeToFocus);
  }

  // packages/server-sdk/src/frame/client/page/stays-inside.ts
  function shiftInto(view, box, align) {
    const starts = box.start - view.start;
    const ends = box.end - view.end;
    if (align === "start") return starts;
    if (align === "end") return ends;
    if (align === "center") return (starts + ends) / 2;
    if (starts * ends <= 0) return 0;
    return Math.abs(starts) < Math.abs(ends) ? starts : ends;
  }
  var parentBox = (el) => el.assignedSlot ?? el.parentElement ?? (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null);
  var px = (length) => parseFloat(length) || 0;
  function scrollIntoPage(el, where) {
    if (el.getClientRects().length === 0) return;
    const page = document.scrollingElement;
    const own = getComputedStyle(el);
    let { position } = own;
    for (let box = el === page ? el : parentBox(el); box && position !== "fixed"; box = parentBox(box)) {
      const style = getComputedStyle(box);
      ({ position } = style);
      if (box !== page && style.overflowX === "visible" && style.overflowY === "visible") continue;
      const at = el.getBoundingClientRect();
      const around2 = box === page ? { top: 0, left: 0 } : box.getBoundingClientRect();
      const top = around2.top + box.clientTop;
      const left = around2.left + box.clientLeft;
      const down = shiftInto(
        { start: top + px(style.scrollPaddingTop), end: top + box.clientHeight - px(style.scrollPaddingBottom) },
        { start: at.top - px(own.scrollMarginTop), end: at.bottom + px(own.scrollMarginBottom) },
        where.block ?? "start"
      );
      const across = shiftInto(
        { start: left + px(style.scrollPaddingLeft), end: left + box.clientWidth - px(style.scrollPaddingRight) },
        { start: at.left - px(own.scrollMarginLeft), end: at.right + px(own.scrollMarginRight) },
        where.inline ?? "nearest"
      );
      if (down || across) scrollBoxTo(box, box.scrollTop + down, box.scrollLeft + across);
    }
  }
  function staysInside() {
    let moment = 0;
    const last = { used: 0, sent: 0, left: 0, read: 0 };
    const now2 = (what) => void (last[what] = ++moment);
    addEventListener("blur", () => now2("left"));
    for (const type of ["pointerdown", "mousedown", "keydown", "click"]) addEventListener(type, (ev) => void (ev.isTrusted && now2("used")), true);
    const personActs = () => {
      if (last.sent > last.used) return false;
      const use = navigator.userActivation;
      return !use || use.isActive && last.used >= last.left || use.hasBeenActive && document.hasFocus();
    };
    goThrough(Element.prototype, "scrollIntoView", (browser, on, [where]) => {
      if (personActs() || !(on instanceof Element)) return browser(where);
      scrollIntoPage(on, isRecord(where) ? where : { block: where === false ? "end" : "start" });
    });
    for (const kind of [HTMLElement, SVGElement, ...typeof MathMLElement === "undefined" ? [] : [MathMLElement]]) {
      goThrough(kind.prototype, "focus", (browser, on, [options]) => {
        const quiet2 = isRecord(options) && options.preventScroll === true;
        if (quiet2 || last.used >= last.sent || !(on instanceof Element)) return browser(options);
        browser({ ...isRecord(options) ? options : {}, preventScroll: true });
        if (on !== document.body && on.matches(":focus")) scrollIntoPage(on, { block: "nearest" });
      });
    }
    for (const position of ["scrollY", "pageYOffset"]) {
      goThrough(window, position, (browser) => {
        now2("read");
        return browser();
      });
    }
    movesPageAround(personActs, () => last.read > last.used);
    return () => now2("sent");
  }

  // packages/server-sdk/src/frame/client/page/shown-inside.ts
  var MIN_LAYOUT_WIDTH = 200;
  var NEARLY_FITS = 40;
  var NO_BAR = "data-no-bar";
  var SHOWN_INSIDE_CSS = `
[${NO_BAR}] { scrollbar-width: none !important; }
@media (width < ${MIN_LAYOUT_WIDTH}px) { html { min-width: ${MIN_LAYOUT_WIDTH}px !important; } }
/* A chart drawn at a fixed size gives way to a narrower frame. */
:where(canvas[style*="box-sizing: border-box"]) { max-width: 100%; }
`;
  function shownInside() {
    if (named.within !== true || !framed || nested) return;
    const root = document.documentElement;
    root.setAttribute("data-embedded", "");
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(SHOWN_INSIDE_CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const fits = () => {
      root.toggleAttribute(NO_BAR, root.scrollHeight - innerHeight < NEARLY_FITS && root.scrollWidth <= root.clientWidth + 1);
    };
    new ResizeObserver(fits).observe(root);
    addEventListener("resize", fits);
    const wasSent = staysInside();
    const show = pagePath === openedPath ? showPart2(location.hash.slice(1), (shown) => sheet.replaceSync(SHOWN_INSIDE_CSS + (shown ? SHOWN_PART_CSS : ""))) : null;
    addEventListener(
      "message",
      (ev) => {
        if (ev.source !== parentWin || ev.origin !== SHELL || !isRecord(ev.data)) return;
        const goto = ev.data.__frame_anchor_goto;
        if (!goto && !("__frame_embed_input" in ev.data)) return;
        wasSent();
        if (isRecord(goto) && typeof goto.fragment === "string") show?.(goto.fragment);
      },
      true
    );
  }

  // packages/server-sdk/src/frame/client/page/tab-way-out.ts
  var ESCAPES = 2;
  var MOVED_BY_TAB_MS = 500;
  var LEAVE_MS = 1e3;
  var MODIFIER_KEYS = ["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"];
  function openTabWayOut() {
    let escapes = 0;
    let tabAt = -Infinity;
    let keepsTab = false;
    let toldAt = -Infinity;
    let left = false;
    const leave = () => {
      toldAt = Date.now();
      post({ __frame_embed_escape: true });
    };
    const startOver = (ev) => {
      if (!ev.isTrusted) return;
      escapes = 0;
      keepsTab = false;
    };
    const back = (ev) => {
      if (ev.isTrusted) left = false;
    };
    addEventListener(
      "keydown",
      (ev) => {
        if (!ev.isTrusted || ev.repeat || MODIFIER_KEYS.includes(ev.key)) return;
        left = false;
        toldAt = -Infinity;
        if (ev.key === "Escape" && !ev.isComposing && ev.keyCode !== 229) {
          escapes++;
          tabAt = -Infinity;
          return;
        }
        const asked = escapes >= ESCAPES && !document.fullscreenElement;
        escapes = 0;
        if (ev.key !== "Tab" || ev.ctrlKey || ev.altKey || ev.metaKey) {
          tabAt = -Infinity;
          return;
        }
        tabAt = Date.now();
        const keptBefore = keepsTab;
        setTimeout(() => {
          if (ev.defaultPrevented) keepsTab = true;
          if (asked && (keepsTab || keptBefore)) leave();
        }, 0);
      },
      true
    );
    addEventListener("pointerdown", startOver, true);
    addEventListener("blur", (ev) => {
      startOver(ev);
      if (Date.now() - toldAt <= LEAVE_MS) left = true;
      toldAt = -Infinity;
    });
    for (const type of ["pointerdown", "click"]) addEventListener(type, back, true);
    addEventListener("focus", back);
    return {
      leave,
      mayTakeFocus() {
        if (Date.now() - tabAt < MOVED_BY_TAB_MS) keepsTab = true;
        return !left || document.hasFocus();
      }
    };
  }

  // packages/server-sdk/src/frame/client/page/touch-text.ts
  var isTouchWebKit = () => CSS.supports("-webkit-touch-callout", "default");
  function growthAt(zoom, sizeAdjust, fontSize) {
    const measure = (partZoom) => {
      const part = document.createElement("div");
      part.style.cssText = `position:fixed;visibility:hidden;width:900px;max-width:none!important;zoom:${partZoom};-webkit-text-size-adjust:${sizeAdjust}`;
      const letter = document.createElement("span");
      letter.style.cssText = `display:inline!important;font-size:${fontSize}px`;
      letter.textContent = "M";
      part.append(letter);
      document.documentElement.append(part);
      const size = parseFloat(getComputedStyle(letter).fontSize);
      const share = letter.getBoundingClientRect().width / part.getBoundingClientRect().width;
      part.remove();
      return { size, share };
    };
    const [zoomed, plain] = [measure(zoom), measure(1)];
    return Math.max(zoomed.size / plain.size, zoomed.share / plain.share || 0);
  }
  var enlargesZoomedText = (sizeAdjust = "100%") => isTouchWebKit() && growthAt(0.5, sizeAdjust, 100) >= 1.5;
  function addSheet(css) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  }
  var WHOLE_WIDTHS = [675, 793, 816, 1056, 1122];
  var DATE_FIELDS = ["date", "datetime-local", "month", "time", "week"].map((type) => `[type=${type}]`).join();
  var hiddenHeight = (box) => box.scrollHeight - box.clientHeight;
  var PAPER_TEXT = "@layer own{body{-webkit-text-size-adjust:100%!important}}";
  var ON_PAPER = `@media print{${PAPER_TEXT}}`;
  var LOOK_AGAIN_MS = 200;
  function keepEnlargedTextInside() {
    let sheet;
    let watch3;
    let timer;
    let helped = [];
    const hopeless = /* @__PURE__ */ new WeakSet();
    let lastHeights = /* @__PURE__ */ new Map();
    const later = () => {
      timer ??= setTimeout(() => {
        timer = void 0;
        look();
      }, LOOK_AGAIN_MS);
    };
    const cutBoxes = () => [...document.querySelectorAll("body, body *")].filter((box) => box.clientWidth >= 500 && box.clientHeight >= 500 && hiddenHeight(box) > 40 && !hopeless.has(box) && /hidden|clip/.test(getComputedStyle(box).overflowY));
    const look = () => {
      if (!document.body || helped.some((box) => box.clientHeight > 0)) return;
      const helpedBefore = helped.length > 0 ? helped : null;
      helped = [];
      if (helpedBefore) sheet?.replaceSync(ON_PAPER);
      if (!(parseFloat(getComputedStyle(document.body).getPropertyValue("-webkit-text-size-adjust")) > 100)) return;
      sheet ??= addSheet(ON_PAPER);
      if (!watch3) {
        watch3 = new ResizeObserver(later);
        watch3.observe(document.documentElement);
      }
      const boxes = cutBoxes();
      const heights = new Map(boxes.map((box) => [box, box.clientHeight]));
      const standsStill = boxes.every((box) => lastHeights.get(box) === box.clientHeight);
      lastHeights = heights;
      if (boxes.length === 0) return;
      if (!standsStill) {
        if (helpedBefore) {
          helped = helpedBefore;
          sheet.replaceSync(PAPER_TEXT);
        }
        return later();
      }
      const hidden = new Map(boxes.map((box) => [box, hiddenHeight(box)]));
      const scrolled = [...document.querySelectorAll("*")].filter((box) => box.scrollTop || box.scrollLeft).map((box) => ({ box, top: box.scrollTop, left: box.scrollLeft }));
      sheet.replaceSync(PAPER_TEXT);
      helped = boxes.filter((box) => hiddenHeight(box) < Math.min(hidden.get(box) / 2, 100));
      for (const box of helped) watch3.observe(box);
      if (helped.length > 0) return;
      sheet.replaceSync(ON_PAPER);
      for (const box of boxes) hopeless.add(box);
      for (const { box, top, left } of scrolled) if (box.scrollTop !== top || box.scrollLeft !== left) box.scrollTo({ top, left, behavior: "instant" });
    };
    for (const type of ["DOMContentLoaded", "load", "resize"]) addEventListener(type, later);
    later();
  }
  function keepTouchTextInside() {
    if (!isTouchWebKit()) return;
    const keep = ":where(html){-webkit-text-size-adjust:100%}";
    addSheet(enlargesZoomedText() ? `@media ${WHOLE_WIDTHS.map((width) => `(width:${width}px)`).join()}{${keep}}` : keep);
    addSheet(`:where(input:is(${DATE_FIELDS}):not([class*=max-w])){max-width:-webkit-fill-available}`);
    keepEnlargedTextInside();
  }

  // packages/server-sdk/src/frame/client/page/type-on.ts
  function typeInto(ev, giveFocus) {
    const { body } = document;
    if (!ev.isTrusted || ev.key === "Escape" || ev.defaultPrevented || ev.target !== body || document.activeElement !== body) return false;
    giveFocus();
    const field = document.activeElement;
    if (!field || field === body) return false;
    ev.stopImmediatePropagation();
    const { key, code, location: location2, repeat, isComposing, keyCode, ctrlKey, shiftKey, altKey, metaKey } = ev;
    const there = new KeyboardEvent(ev.type, {
      key,
      code,
      location: location2,
      repeat,
      isComposing,
      keyCode,
      ctrlKey,
      shiftKey,
      altKey,
      metaKey,
      modifierAltGraph: ev.getModifierState("AltGraph"),
      bubbles: true,
      cancelable: true,
      composed: true
    });
    if (!field.dispatchEvent(there)) ev.preventDefault();
    return true;
  }
  function caretToEnd(el) {
    if (!(el instanceof HTMLInputElement) || el.type !== "number" && el.type !== "email") return;
    const move = () => getSelection()?.modify("move", "forward", "lineboundary");
    if (document.activeElement === el) move();
    else el.addEventListener("focus", move, { once: true });
  }

  // packages/server-sdk/src/frame/client/page/voice-over.ts
  function readAgainOnceShown() {
    if (!isTouchWebKit()) return;
    void loaded.then(() => nextFrame(() => {
      const { documentElement: root } = document;
      if (root.hasAttribute("aria-hidden")) return;
      root.getBoundingClientRect();
      root.setAttribute("aria-hidden", "true");
      root.removeAttribute("aria-hidden");
    }));
  }

  // packages/server-sdk/src/frame/client/page.ts
  (() => {
    "use strict";
    const w = window;
    if (w.__openArtifactsPage) return;
    w.__openArtifactsPage = true;
    listenToShell();
    shownInside();
    stopObserversOnLeave();
    if (!nested) keepReadingPlace();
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
      const named3 = [el.name, el.id].some((text) => {
        const words = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
        return words.some((word, i) => SECRET_WORD.test(word) || SECRET_PAIR.test(`${word} ${words[i + 1] ?? ""}`));
      });
      return named3 || SECRET_AUTOCOMPLETE.test(el.getAttribute("autocomplete") ?? "") || SECRET_AUTOCOMPLETE.test(el.form?.getAttribute("autocomplete") ?? "");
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
    const scrolls2 = (el, top, left) => {
      const style = getComputedStyle(el);
      const can = /auto|scroll|overlay/;
      return (top === 0 || can.test(style.overflowY)) && (left === 0 || can.test(style.overflowX));
    };
    const isWindowScroller = (el) => el === document.body || el === document.documentElement || el === document.scrollingElement;
    function captureReload(gen, seq) {
      const state = { gen, at: Date.now(), path: pagePath, seq };
      const offset = (el) => [Math.round(el.scrollTop), Math.round(el.scrollLeft)];
      const scrolled = [...document.querySelectorAll("[id]")].filter((el) => el.id.length <= 128 && offset(el).some(Boolean) && !isWindowScroller(el));
      const boxes = scrolled.map((el) => [el.id, ...offset(el)]);
      for (const [id, top, left] of notPutBack()) if (!boxes.some(([had]) => had === id)) boxes.push([id, top, left, true]);
      if (boxes.length) state.boxes = boxes.slice(0, MAX_BOXES);
      const target = fragmentTarget();
      const above = [];
      let up = target?.parentElement ?? null;
      for (let steps = 1; up && steps <= MAX_UP && above.length < MAX_BOXES; up = up.parentElement, steps++) {
        const top = Math.round(up.scrollTop);
        const left = Math.round(up.scrollLeft);
        if ((top || left) && (!up.id || up === document.body) && !isWindowScroller(up) && scrolls2(up, top, left)) above.push([steps, up.localName, top, left]);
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
    function forgetReload() {
      unstore(RELOAD_KEY);
      unstore(INPUT_KEY);
    }
    function readReload() {
      const value = readStored(RELOAD_KEY);
      if (!isRecord(value) || value.path !== pagePath || typeof value.at !== "number" || Date.now() - value.at > RELOAD_FRESH_MS) {
        forgetReload();
        return null;
      }
      return value;
    }
    function readInputs() {
      const value = readStored(INPUT_KEY);
      return Array.isArray(value) ? value.filter((e) => isRecord(e) && typeof e.seq === "number" && typeof e.type === "string" && INPUT_TYPES.includes(e.type)).slice(0, MAX_INPUTS) : [];
    }
    let notPutBack = () => [];
    let putBackNow = () => void 0;
    function restoreBoxes(state, done, force) {
      let all = true;
      const wanted = (state.boxes ?? []).map(([id, top, left]) => [document.getElementById(id), top, left]);
      const target = fragmentTarget();
      for (const [steps, tag, top, left] of state.above ?? []) {
        let up = target;
        for (let i = 0; up && i < Math.min(steps, MAX_UP); i++) up = up.parentElement;
        if (up && up.localName === tag && (!up.id || up === document.body) && !isWindowScroller(up) && scrolls2(up, top, left)) wanted.push([up, top, left]);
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
      caretToEnd(el);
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
      if (!sel) return;
      try {
        if (value === void 0 || el.value === value) el.setSelectionRange(sel[0], sel[1]);
        else if (el.selectionEnd === 0) el.setSelectionRange(...caretIn(el.value, value, sel));
      } catch {
      }
    }
    function caretIn(text, was, [from, to]) {
      const at = text.endsWith(was.slice(to)) ? text.length - (was.length - to) : text.startsWith(was.slice(0, from)) ? from : text.length;
      return [at, at];
    }
    function typesOn(ev, state) {
      const field = focusTargetOf(state);
      if (ev.key === "Escape" || !field || state.focus?.inactive) return false;
      if (document.activeElement !== field && (document.activeElement !== document.body || ev.target !== document.body)) return false;
      const press2 = readInputs().findLast((input) => input.type === "pointerdown");
      return !press2 || press2.id === field.id;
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
    const COMPOSING_MS = 1500;
    let composing = false;
    if (!nested) {
      addEventListener("compositionstart", () => composing = true, true);
      addEventListener("compositionend", () => composing = false, true);
    }
    fromShell.set("__frame_hot_capture", (m) => {
      const gen = typeof m.gen === "number" ? m.gen : 0;
      let taken = false;
      const take = () => {
        if (taken) return;
        taken = true;
        if (!nested) {
          try {
            putBackNow();
            store(RELOAD_KEY, captureReload(gen, inputSeq));
          } catch {
            unstore(RELOAD_KEY);
          }
          startRecording();
        }
        post({ __frame_hot_state: true, gen });
      };
      if (!composing) return take();
      post({ __frame_hot_held: true, gen });
      addEventListener("compositionend", () => setTimeout(take), { capture: true, once: true });
      setTimeout(take, COMPOSING_MS);
    });
    if (!nested) {
      addEventListener("input", (ev) => {
        if ((ev.isTrusted || replayed.has(ev)) && isTextField(ev.target)) edited.add(ev.target);
      }, true);
      const state = readReload();
      if (state) putBack2(state);
    }
    function putBack2(state) {
      let personActed = false;
      let played = state.seq;
      let pageSet;
      const stopped = /* @__PURE__ */ new Set();
      const playInputs = () => {
        const later = readInputs().filter((input) => input.seq > played);
        if (!later.length) return;
        played = later.at(-1).seq;
        pageSet ??= fieldsThePageSet(state);
        for (const input of later) {
          try {
            replay(input, pageSet, stopped);
          } catch {
          }
        }
      };
      if (document.readyState === "complete") {
        delete state.focus;
        forgetReload();
      }
      const catchUp = () => {
        restoreFocus(state);
        playInputs();
      };
      for (const type of ["keydown", "pointerdown"]) addEventListener(type, (ev) => {
        if (!ev.isTrusted) return;
        if (!personActed) {
          if (ev instanceof KeyboardEvent && typesOn(ev, state)) {
            if (document.activeElement === document.body) typeInto(ev, catchUp);
            else catchUp();
          }
          forgetReload();
        }
        personActed = true;
        backgroundDraft = null;
      }, { capture: true });
      const done = /* @__PURE__ */ new WeakSet();
      notPutBack = () => personActed || Date.now() - state.at > RELOAD_FRESH_MS ? [] : (state.boxes ?? []).filter(([id, , , handedOn]) => {
        const box = document.getElementById(id);
        return !handedOn && !(box && done.has(box));
      });
      void parsed.then(() => {
        let frames = 0;
        const step = () => {
          if (personActed) return;
          if (restoreBoxes(state, done, false)) return;
          if (++frames < RESTORE_FRAMES) nextFrame(step);
          else void loaded.then(() => nextFrame(() => !personActed && restoreBoxes(state, done, true)));
        };
        step();
        if (!document.hidden) nextFrame(() => !personActed && restoreFocus(state));
      });
      putBackNow = () => {
        if (!personActed) catchUp();
      };
      void loaded.then(() => {
        const restore = () => {
          if (personActed) return;
          putBackNow();
          window.addEventListener("storage", (ev) => {
            if (ev.key === INPUT_KEY && !personActed) playInputs();
          });
          void inFront.then(forgetReload);
        };
        if (document.hidden) restore();
        else nextFrame(restore);
      });
    }
    const ANCHOR = /^(?:[A-Za-z0-9._~-]{1,128}|\/[^#\\]{0,1023})$/;
    if (!nested && pagePath === openedPath) {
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
      const { navigation: navigation3 } = window;
      if (navigation3 instanceof EventTarget) navigation3.addEventListener("currententrychange", reportAnchor);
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
        if (fragment !== null) void arriveAt(fragment);
      });
    }
    if (framed && !nested) {
      followFragment();
      fromShell.set("__open_artifacts_comments", (m) => {
        if (m.op === "mode") setCommenting(m.on === true);
      });
      followLinks();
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
      return (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.hasAttribute("data-frame-waiting-field") && at.value === "";
    }
    function hostKeyPressed(ev, keys) {
      if (ev.isComposing || ev.keyCode === 229 || typeof ev.key !== "string") return null;
      return keys.find((k) => {
        if (ev.metaKey !== (k.meta === true) || ev.ctrlKey !== (k.ctrl === true) || ev.shiftKey !== (k.shift === true) || ev.altKey !== (k.alt === true)) return false;
        if (k.alt && k.ctrl && ev.getModifierState?.("AltGraph")) return false;
        const letter = /^Key([A-Z])$/.exec(k.key)?.[1];
        const plain = /^[a-z]$/i.test(k.key) ? typesLetter(ev, k.key) : ev.key.toLowerCase() === k.key.toLowerCase();
        const same = !k.alt ? plain : letter && !k.meta ? letterOf(ev) === letter : ev.code.toLowerCase() === k.key.toLowerCase();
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
      removeEventListener("keydown", onHostKeyLast);
      addEventListener("keydown", onHostKeyLast);
      const k = hostKeyPressed(ev, hostKeys.filter(onlyAlt));
      if (!k || ev.defaultPrevented || document.fullscreenElement) return;
      ev.stopImmediatePropagation();
      sendHostKey(ev, k);
    }
    function onHostKeyLast(ev) {
      const k = hostKeyPressed(ev, hostKeys.filter((key) => !onlyAlt(key)));
      if (k && !ev.defaultPrevented && !document.fullscreenElement) sendHostKey(ev, k);
    }
    const focusedElement2 = () => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    };
    fromShell.set("__frame_leave_field", () => {
      heldFocus = null;
      forgetFocus();
      const el = focusedElement2();
      if (el instanceof HTMLElement && (el.closest(TYPING_FIELD) !== null || el.isContentEditable)) el.blur();
    });
    const FOCUSABLE = "a[href],area[href],button,input:not([type=hidden]),select,textarea,iframe,object,embed,summary,audio[controls],video[controls],[contenteditable]:not([contenteditable=false]),[tabindex]:not(body)";
    const scroller = () => document.scrollingElement ?? document.documentElement;
    const scrollsOwnBox = (el) => {
      const style = getComputedStyle(el);
      return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight || /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth;
    };
    function windowScrolls() {
      const root = scroller();
      let style = getComputedStyle(root);
      if (style.overflowX === "visible" && style.overflowY === "visible" && document.body) style = getComputedStyle(document.body);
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
      if (matchMedia("(pointer: coarse)").matches) return;
      if (!isChromium) return stopAtScrollers(FOCUSABLE, scrollsOwnBox);
      let ours = null;
      let ring = false;
      let done = false;
      let keptScroll = null;
      let pointing = false;
      const showRing = (on) => {
        if (on === ring) return;
        ring = on;
        post({ __frame_page_ring: on });
      };
      const leave = () => {
        done = true;
        showRing(false);
        watcher.disconnect();
        sizes.disconnect();
      };
      const check = () => {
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
      const later = unhurried(check);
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
        keptScroll = { top: root.scrollTop, left: root.scrollLeft };
        setTimeout(() => keptScroll = null, 0);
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
          if (keptScroll && ev.target === ours) scroller().scrollTo({ ...keptScroll, behavior: "instant" });
          keptScroll = null;
          showRing(ev.target === ours && ours?.matches(":focus-visible") === true);
        },
        true
      );
      document.addEventListener("blur", () => showRing(false), true);
      void document.fonts?.ready.then(later, () => {
      });
      later();
    }
    let shellHidden = false;
    let heldFocus = null;
    let forgetFocus = () => {
    };
    let mayTakeFocus = () => true;
    const guardedDocuments = /* @__PURE__ */ new WeakSet();
    const guards = /* @__PURE__ */ new WeakSet();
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
    const FOCUS_FEATURE = "focus-without-user-activation";
    function waitIfRefused(el) {
      const { featurePolicy } = document;
      if (!isElement(el) || document.hasFocus() || !featurePolicy?.features().includes(FOCUS_FEATURE) || featurePolicy.allowsFeature(FOCUS_FEATURE)) return;
      if (el.isConnected && el.ownerDocument === document && document.activeElement !== el && navigator.userActivation?.hasBeenActive !== true) heldFocus = el;
    }
    function guardFocus(win) {
      if (guardedDocuments.has(win.document)) return;
      guardedDocuments.add(win.document);
      const wrap = (owner, method) => {
        const original = owner ? Reflect.get(owner, method) : void 0;
        if (!owner || typeof original !== "function" || guards.has(original)) return;
        const guard = function(...args) {
          if (method === "focus" && !mayTakeFocus()) return void 0;
          if (!shellHidden || document.hasFocus() || navigator.userActivation?.isActive === true) {
            const answer = Reflect.apply(original, this, args);
            if (method === "focus") waitIfRefused(this);
            return answer;
          }
          holdFocus(this, method);
          return void 0;
        };
        guards.add(guard);
        Reflect.set(owner, method, guard);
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
          const now2 = document.activeElement;
          if (!el.isConnected || now2 && now2 !== document.body) return;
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
      if (typeof init.hostShown === "boolean") setAway(!init.hostShown);
      if (init.inFront === true) fromShell.get("__frame_in_front")?.({});
      if (init.asked !== void 0) fromShell.get("__frame_asked")?.({ id: init.asked });
    }
    if (framed && !nested) watchPlayback();
    takeInit(w.__openArtifactsShellInit);
    fromShell.set("__frame_init", (m) => takeInit(m.__frame_init));
    fromShell.set("__frame_host_keys", (m) => takeHostKeys(m.__frame_host_keys));
    fromShell.set("__frame_host_visible", (m) => {
      if (!isRecord(m.__frame_host_visible)) return;
      const { visible, shown } = m.__frame_host_visible;
      if (typeof visible === "boolean") shellHidden = !visible;
      if (typeof shown === "boolean") setAway(!shown);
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
      let written2 = null;
      let queued2 = false;
      const update = () => {
        queued2 = false;
        const others = document.adoptedStyleSheets.filter((s) => s !== sheet);
        if (document.adoptedStyleSheets[others.length] !== sheet) document.adoptedStyleSheets = [...others, sheet];
        const spot = tapLayerSpot(pageLayers());
        const text = spot === null ? "" : `@layer ${spot ? `${spot}.frame-tap` : ""}{${TAP_RULES}}`;
        if (text !== written2) {
          written2 = text;
          sheet.replaceSync(text);
        }
      };
      const later = () => {
        if (queued2) return;
        queued2 = true;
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
    const print = onDemand("__openArtifactsPrint", "/_runtime/open-artifacts-print.js", false, framed && !nested ? followPrints() : {});
    fromShell.set("__frame_chrome_cmd", (m) => {
      if (m.cmd === "export" && m.format === "print" && typeof m.request === "string") print(m);
    });
    fromShell.set("__frame_print_done", (m) => print(m));
    const markdown = onDemand("__openArtifactsMarkdown", "/_runtime/open-artifacts-markdown.js");
    fromShell.set("__frame_markdown_ask", (m) => markdown({ request: m.request, isSecret }));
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
      passEscapeOn((ev) => typingIn(ev) || closesSomething([document, ...ev.composedPath().filter((at) => at instanceof ShadowRoot)]));
      keepTabStop();
      const wayOut = openTabWayOut();
      mayTakeFocus = wayOut.mayTakeFocus;
      passUnusedInput(wayOut.leave);
      guardFocus(window);
      forgetFocus = giveFocusBack({ wait: (el) => heldFocus = el, takesTyping });
      keepHeldFocus();
      letGoOfFocusInSafari();
      offerSelectedText(takesTyping);
      commaTypesPoint();
      tapsAtOnceOnTouch();
      keepTouchTextInside();
      readAgainOnceShown();
      keepEarlyErrors();
      loadLostFilesAgain();
      followChanges(w.__openArtifactsShellInit?.asked);
      tellWhenDrawn();
    }
  })();
})();
