"use strict";
(() => {
  // packages/server-sdk/src/frame/client/page/selection.ts
  var NO_COMMENTS = "[data-uncommentable],[data-comment-pass]";
  function elementAround(range) {
    const at = range.commonAncestorContainer;
    return at instanceof Element ? at : at.parentElement;
  }
  function wordsRange(typesIn) {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || document.designMode === "on") return null;
    const range = selection.getRangeAt(0);
    const around = elementAround(range);
    const focused = document.activeElement;
    if (!around || around.closest(NO_COMMENTS) || typesIn(around) || focused && (focused.localName === "iframe" || typesIn(focused))) return null;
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
  function selectedWords() {
    const range = wordsRange(() => false);
    const el = range && elementAround(range);
    const box = range && (shownBoxes(range)[0] ?? range.getBoundingClientRect());
    if (!range || !el || !box) return null;
    return { range, el, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  // packages/server-sdk/src/frame/client/runtime/boxes.ts
  var area = (box) => Math.max(0, box.width) * Math.max(0, box.height);
  function overlap([a, lengthA], [b, lengthB]) {
    const start = a > b ? a : b;
    const room = (a > b ? b + lengthB : a + lengthA) - start;
    return [start, Math.max(0, Math.min(room, a > b ? lengthA : lengthB))];
  }
  function shared(a, b) {
    const [left, width] = overlap([a.left, a.width], [b.left, b.width]);
    const [top, height] = overlap([a.top, a.height], [b.top, b.height]);
    return { left, top, width, height };
  }
  var childrenOf = (el) => Array.from(el.childNodes).filter((node) => node.nodeType === 1);
  function isSeen(el) {
    if (!el.getClientRects().length) return false;
    if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const style = getComputedStyle(el);
    return style.visibility === "visible" && style.opacity !== "0";
  }
  var cutsOff = (overflow) => overflow !== "visible" && overflow !== "";
  function insideClips(box, el) {
    let out = box;
    let { position } = getComputedStyle(el);
    for (let at = el.parentElement; at && at !== document.body && at !== document.documentElement && position !== "fixed"; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      position = style.position;
      if (style.display === "inline" || style.display === "contents") continue;
      const across = cutsOff(style.overflowX);
      const down = cutsOff(style.overflowY);
      if (!across && !down) continue;
      const clip = at.getBoundingClientRect();
      out = shared(out, {
        left: across ? clip.left : out.left,
        top: down ? clip.top : out.top,
        width: across ? clip.width : out.width,
        height: down ? clip.height : out.height
      });
    }
    return out;
  }
  function visibleMiddle(el) {
    const box = shared(insideClips(el.getBoundingClientRect(), el), { left: 0, top: 0, width: innerWidth, height: innerHeight });
    return box.width > 0 && box.height > 0 ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
  }
  function wordsOverScene(scene) {
    if (!scene.matches("canvas,video") || document.documentElement.scrollHeight > innerHeight + 1) return null;
    const whole = scene.getBoundingClientRect();
    if (whole.width < innerWidth / 2) return null;
    const layers = [];
    for (let at = scene; at.parentElement && at !== document.body; at = at.parentElement) {
      for (const beside of childrenOf(at.parentElement)) {
        if (beside === at || !beside.textContent?.trim() || beside.matches("script,style,template") || !isSeen(beside)) continue;
        const covers = area(shared(beside.getBoundingClientRect(), whole)) >= area(whole) * 0.8;
        if (covers && getComputedStyle(beside).pointerEvents === "none") layers.push(beside);
      }
    }
    return layers.length === 1 ? layers[0] : null;
  }

  // packages/server-sdk/src/frame/client/runtime/areas.ts
  var SMALLEST_AREA = 12;
  var COVERS = 0.85;
  var NEARLY_COVERS = 0.7;
  var MOST_PARTS = 4096;
  var takesComments = (el) => isSeen(el) && !el.closest("[data-uncommentable],[data-comment-pass]");
  function elementOfArea(drawn, boxOf) {
    const size = area(drawn);
    if (!size) return null;
    const covers = (el, share2) => area(shared(boxOf(el), drawn)) >= size * share2;
    const root = document.documentElement;
    const outward = [];
    for (let el = document.elementFromPoint(drawn.left + drawn.width / 2, drawn.top + drawn.height / 2); el && el !== root && el !== document.body; el = el.parentElement) outward.push(el);
    let found = outward.reverse().find((el) => takesComments(el) && covers(el, COVERS)) ?? (covers(root, COVERS) ? root : null);
    let nearly = true;
    while (found) {
      const inner = childrenOf(found).filter(takesComments);
      let holding = inner.filter((el) => covers(el, COVERS));
      if (holding.length !== 1 && nearly) {
        holding = inner.filter((el) => covers(el, NEARLY_COVERS));
        if (holding.length === 1) nearly = false;
      }
      if (holding.length !== 1) break;
      found = holding[0];
    }
    return found;
  }
  var share = (value) => Math.round(Math.min(1, Math.max(0, value)) * 1e3) / 1e3;
  function sharesOf(drawn, el, boxOf) {
    const whole = boxOf(el);
    const seen = insideClips(drawn, el);
    const width = Math.max(1, whole.width);
    const height = Math.max(1, whole.height);
    const out = [
      share((seen.left - whole.left) / width),
      share((seen.top - whole.top) / height),
      share((seen.left + seen.width - whole.left) / width),
      share((seen.top + seen.height - whole.top) / height)
    ];
    return out[2] > out[0] && out[3] > out[1] ? out : null;
  }
  function readShares(value) {
    if (!Array.isArray(value) || value.length !== 4 || !value.every((v) => typeof v === "number" && v >= 0 && v <= 1)) return null;
    const [left, top, right, bottom] = value;
    return right > left && bottom > top ? [left, top, right, bottom] : null;
  }
  function boxOfShares([left, top, right, bottom], whole) {
    return { left: whole.left + left * whole.width, top: whole.top + top * whole.height, width: (right - left) * whole.width, height: (bottom - top) * whole.height };
  }
  var isHeld = (el, drawn, boxOf) => {
    const box = boxOf(el);
    return area(box) > 0 && area(shared(box, drawn)) >= area(box) / 2;
  };
  var heldChildren = (el, drawn, boxOf) => childrenOf(el).filter((child) => takesComments(child) && isHeld(child, drawn, boxOf));
  function inRuns(numbers) {
    const runs = [];
    for (const n of numbers) {
      const last = runs[runs.length - 1];
      if (last && n === last[1] + 1) last[1] = n;
      else runs.push([n, n]);
    }
    return runs.map(([from, to]) => from === to ? String(from) : `${from} to ${to}`).join(", ");
  }
  var ownWords = (el) => Array.from(el.childNodes).some((node) => node.nodeType === 3 && /[\p{L}\p{N}]/u.test(node.nodeValue ?? ""));
  function unwrapped(el) {
    let at = el;
    while (!at.matches("table,tbody,ul,ol") && at.children.length === 1 && !ownWords(at)) at = childrenOf(at)[0];
    return at;
  }
  var isList = (el, items) => el.matches("ul,ol") || items.length > 2 && !ownWords(el) && items[0].className !== "" && items.every((item) => item.className === items[0].className);
  function partOfTable(table, drawn, boxOf) {
    const rows = Array.from(table.querySelectorAll(":scope > tr, :scope > * > tr")).map((row, i) => {
      const cells = childrenOf(row);
      return {
        cells,
        held: cells.flatMap((cell, at) => isHeld(cell, drawn, boxOf) ? [at + 1] : []),
        kind: row.closest("thead") || i === 0 && !cells.some((cell) => cell.matches("td")) ? "head" : row.closest("tfoot") ? "foot" : "body"
      };
    });
    const taken = rows.filter((row) => row.held.length);
    const first = taken[0];
    if (!first) return null;
    const someCells = first.held.length < first.cells.length;
    if (taken.some((row) => row.held.length < row.cells.length !== someCells || someCells && String(row.held) !== String(first.held))) return null;
    if (!someCells && taken.length === rows.length) return null;
    const body = rows.filter((row) => row.kind === "body");
    const bodyRows = inRuns(body.flatMap((row, i) => row.held.length ? [i + 1] : []));
    const caption = table.querySelector(":scope > caption");
    return [
      caption && isHeld(caption, drawn, boxOf) ? "caption" : "",
      taken.some((row) => row.kind === "head") ? "heading row" : "",
      bodyRows ? `body row ${bodyRows} of ${body.length}` : "",
      taken.some((row) => row.kind === "foot") ? "foot row" : "",
      someCells ? `only cell ${inRuns(first.held)} of ${first.cells.length} in each row` : ""
    ].filter(Boolean).join(", ");
  }
  function partOf(whole, drawn, boxOf) {
    const el = unwrapped(whole);
    if (el.matches("table,thead,tbody")) return partOfTable(el, drawn, boxOf);
    const items = childrenOf(el).filter((item) => area(boxOf(item)) > 0);
    if (!isList(el, items)) return null;
    const held = items.flatMap((item, i) => isHeld(item, drawn, boxOf) ? [i + 1] : []);
    return held.length && held.length < items.length ? `item ${inRuns(held)} of ${items.length}` : null;
  }
  function areaInWords(el, drawn, boxOf) {
    if (el.getElementsByTagName("*").length > MOST_PARTS) return "";
    const own = partOf(el, drawn, boxOf);
    if (own) return `only ${own}`;
    const inner = unwrapped(el);
    if (ownWords(inner) || inner.matches("table,thead,tbody")) return "";
    const children = childrenOf(inner);
    const parts = children.map((child) => area(shared(boxOf(child), drawn)) ? partOf(child, drawn, boxOf) : null);
    const whole = children.flatMap((child, i) => !parts[i] && isHeld(child, drawn, boxOf) ? [i + 1] : []);
    const shown = children.filter((child) => area(boxOf(child)) > 0).length;
    if (!parts.some(Boolean) && (!whole.length || whole.length === shown)) return "";
    return [whole.length ? `its child element${whole.length > 1 ? "s" : ""} ${inRuns(whole)}` : "", ...parts.flatMap((part, i) => part ? [`in its child element ${i + 1} only ${part}`] : [])].filter(Boolean).join("; ");
  }

  // packages/server-sdk/src/frame/client/runtime/deck.ts
  var SLIDES = '[data-deck-slide],.slide,[aria-roledescription="slide"]';
  var WRAPPED_SLIDES = ".slide-wrapper";
  var FEWEST = 2;
  var MOST = 512;
  var TURN_MS = 900;
  var KEY_PAUSE_MS = 50;
  var MOST_ROUNDS = 40;
  var MOST_BUILDS = 8;
  var windowBox = () => ({ left: 0, top: 0, width: innerWidth, height: innerHeight });
  function slidesOfPage() {
    const marked = document.querySelector(SLIDES) ? SLIDES : WRAPPED_SLIDES;
    const sets = /* @__PURE__ */ new Map();
    for (const el of document.querySelectorAll(marked)) {
      const holder = el.parentElement;
      if (holder && !holder.closest(marked)) sets.set(holder, [...sets.get(holder) ?? [], el]);
    }
    let slides = [];
    for (const set of sets.values()) {
      if (set.length >= FEWEST && set.length <= MOST && set.length > slides.length && set.some((el) => el.getBoundingClientRect().width >= innerWidth / 2)) slides = set;
    }
    const length = document.documentElement.scrollHeight;
    if (length <= innerHeight * 1.25) return slides;
    const boxes = slides.map((el) => el.getBoundingClientRect()).filter((box) => box.height > 0);
    return Math.max(...boxes.map((box) => box.bottom)) - Math.min(...boxes.map((box) => box.top)) >= length / 2 ? slides : [];
  }
  var showing = (slide) => isSeen(slide) ? area(shared(slide.getBoundingClientRect(), windowBox())) : 0;
  function openSlide(slides) {
    const shares = slides.map(showing);
    const most = Math.max(0, ...shares);
    return most ? shares.indexOf(most) : -1;
  }
  function scrollsTo(slide, open) {
    const [wanted, shown] = [slide, open].map((el) => el.getBoundingClientRect());
    if (wanted.height === 0) return false;
    const isBeyond = (way, size, other) => 2 * Math.abs(way) >= Math.min(size, other);
    const down = isBeyond(wanted.y - shown.y, wanted.height, shown.height);
    const across = isBeyond(wanted.x - shown.x, wanted.width, shown.width);
    if (!down && !across) return false;
    const root = document.scrollingElement;
    for (let el = slide.parentElement; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const scrolls = (overflow) => el === root ? !/hidden|clip/.test(overflow) : /auto|scroll/.test(overflow);
      if (down && scrolls(style.overflowY) && el.scrollHeight > el.clientHeight + 1 || across && scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
    }
    return false;
  }
  function press(key) {
    const init = { key, code: key, keyCode: key === "ArrowRight" ? 39 : 37, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent("keydown", init));
    document.body.dispatchEvent(new KeyboardEvent("keyup", init));
  }
  var pause = (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), reject(new Error("The person moved on."))), { once: true });
  });
  var turning = null;
  async function turn(index, signal) {
    let before = -1;
    let builds = 0;
    let changed = false;
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const slides = slidesOfPage();
      const open = openSlide(slides);
      if (!slides[index] || open < 0 || open === index) return;
      if (open === before && (!changed || ++builds > MOST_BUILDS)) return;
      if (open !== before) builds = 0;
      const distance = Math.abs(index - open);
      const keys = builds ? Math.min(distance, 4) : distance;
      changed = false;
      const watch = new MutationObserver((changes) => changed ||= changes.some((change) => change.type !== "attributes" || change.target !== slides[open]));
      watch.observe(slides[open], { subtree: true, childList: true, attributes: true, characterData: true });
      try {
        for (let n = 0; n < keys; n++) {
          if (n && builds) await pause(KEY_PAUSE_MS, signal);
          press(index > open ? "ArrowRight" : "ArrowLeft");
        }
        await pause(TURN_MS, signal);
      } finally {
        watch.disconnect();
      }
      before = open;
    }
  }
  function turnToSlideOf(el, shown) {
    turning?.abort();
    turning = null;
    const slides = slidesOfPage();
    const index = slides.findIndex((slide) => slide.contains(el));
    const open = openSlide(slides);
    if (index < 0 || open < 0 || index === open || scrollsTo(slides[index], slides[open])) return false;
    const deck = slides[index].parentElement;
    const stop = new AbortController();
    turning = stop;
    for (const type of ["keydown", "pointerdown", "wheel"]) {
      window.addEventListener(type, (ev) => {
        if (ev.isTrusted) stop.abort();
      }, { capture: true, passive: true, signal: stop.signal });
    }
    const done = () => {
      if (turning === stop) turning = null;
      if (stop.signal.aborted) return;
      stop.abort();
      shown();
    };
    if (typeof deck.goTo === "function") {
      deck.goTo(index);
      void pause(TURN_MS, stop.signal).then(done, () => {
      });
    } else {
      void turn(index, stop.signal).then(done, () => {
      });
    }
    return true;
  }

  // packages/server-sdk/src/frame/client/runtime/keys.ts
  var ENTER_ROLES = "button link checkbox radio switch combobox listbox option menu menubar menuitem grid gridcell searchbox slider spinbutton tab tablist textbox toolbar tree treeitem treegrid application".split(" ").map((role) => `[role~="${role}"]`).join(",");
  var ANSWERS_ENTER = `a[href],area[href],button,input,select,textarea,summary,audio,video,iframe,object,embed,${ENTER_ROLES}`;
  var NOT_FOR_COMMENTS = '[contenteditable]:not([contenteditable="false" i]),[data-comment-pass],[data-uncommentable],[inert]';
  var IME_KEY = 229;
  function isPlainStop(el) {
    if (el === document.body || el === document.documentElement || !el.hasAttribute("tabindex")) return false;
    if (el.localName.includes("-") && !el.shadowRoot) return false;
    return !el.matches(ANSWERS_ENTER) && !el.closest(NOT_FOR_COMMENTS);
  }
  var isAnswer = (change) => change.type !== "attributes" || !change.attributeName?.includes("focus") && change.target !== document.documentElement && change.target !== document.body;
  function whenUnanswered(ev, unanswered) {
    const focused = document.activeElement;
    let answered = false;
    const watch = new MutationObserver((changes) => answered ||= changes.some(isAnswer));
    watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    const after = (same) => {
      if (same !== ev) return;
      answered ||= watch.takeRecords().some(isAnswer);
      if (!answered && !ev.defaultPrevented && document.activeElement === focused) unanswered();
    };
    window.addEventListener(ev.type, after);
    setTimeout(() => {
      window.removeEventListener(ev.type, after);
      watch.disconnect();
    });
  }
  function enterOnOwnStops(ready, press2, signal) {
    let pending = null;
    let clicked = 0;
    window.addEventListener("click", () => clicked++, { capture: true, signal });
    window.addEventListener("keydown", (ev) => {
      pending = null;
      const el = ev.target;
      if (ev.key !== "Enter" || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing || ev.keyCode === IME_KEY) return;
      if (!ready() || !(el instanceof Element) || !isPlainStop(el)) return;
      const before = el.getBoundingClientRect();
      const clicks = clicked;
      whenUnanswered(ev, () => {
        pending = () => {
          if (clicked !== clicks) return;
          const box = el.getBoundingClientRect();
          if (!visibleMiddle(el) && box.x === before.x && box.y === before.y) el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
          const at = visibleMiddle(el);
          if (at) press2(el, at.x, at.y);
        };
      });
    }, { capture: true, signal });
    window.addEventListener("keypress", (ev) => {
      const place = pending;
      pending = null;
      if (place && ev.key === "Enter") whenUnanswered(ev, place);
    }, { capture: true, signal });
  }
  function watchAlt({ ready, held }) {
    let over = null;
    let on = false;
    const set = (next) => {
      if (next === on) return;
      on = next;
      held(on);
    };
    const alone = (ev) => ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey;
    const takes = (el) => !!el && !document.pointerLockElement && document.documentElement.getAttribute("data-comment-alt") !== "off" && !el.closest(`input,textarea,select,${NOT_FOR_COMMENTS}`);
    window.addEventListener("pointermove", (ev) => {
      over = ev.pointerType === "mouse" && ev.target instanceof Element ? ev.target : null;
      if (on && !ev.altKey) set(false);
    }, { capture: true, passive: true });
    window.addEventListener("keydown", (ev) => {
      if (ev.key !== "Alt") return set(false);
      const typing = ev.target instanceof Element && ev.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false" i])');
      if (alone(ev) && !typing && takes(over) && ready()) set(true);
    }, { capture: true });
    window.addEventListener("keyup", (ev) => {
      if (ev.key === "Alt") set(false);
    }, { capture: true });
    window.addEventListener("blur", (ev) => {
      if (ev.target === window) set(false);
    });
    document.documentElement?.addEventListener("pointerleave", () => {
      over = null;
      set(false);
    });
  }

  // packages/server-sdk/src/frame/client/runtime/pointer.ts
  var STEADY = 5;
  var STEADY_TOUCH = 16;
  var RELEASE_WAIT_MS = 200;
  var TAP_CLICK_MS = 700;
  var EDITABLE = 'input,textarea,select,[contenteditable]:not([contenteditable="false" i])';
  var insideWindow = (x, y) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  function onScrollbar(ev, target) {
    const root = document.documentElement;
    const across = getComputedStyle(root).direction === "rtl" ? innerWidth - ev.clientX : ev.clientX;
    if (root.clientWidth > 0 && (across >= root.clientWidth || ev.clientY >= root.clientHeight)) return true;
    if (!(target instanceof HTMLElement) || target === root || target === document.body || !/auto|scroll/.test(getComputedStyle(target).overflow)) return false;
    const box = target.getBoundingClientRect();
    const scale = box.width / (target.offsetWidth || box.width || 1) || 1;
    return ev.clientX >= box.left + (target.clientLeft + target.clientWidth) * scale || ev.clientY >= box.top + (target.clientTop + target.clientHeight) * scale;
  }
  function onWords(x, y, target) {
    const style = getComputedStyle(target);
    if ((style.userSelect || style.webkitUserSelect) === "none") return false;
    const range = document.createRange();
    for (const node of target.childNodes) {
      if (node.nodeType !== 3 || !node.nodeValue?.trim()) continue;
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        const above = Math.max(2, line.height / 2);
        if (x >= line.left - 2 && x <= line.right + 2 && y >= line.top - above && y <= line.bottom + above) return true;
      }
    }
    return false;
  }
  function selectionKey() {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed) return "";
    return [selection.anchorOffset, selection.focusOffset, selection.toString()].join(" ");
  }
  function watchPointer(comment) {
    const over = new AbortController();
    const heard = { capture: true, signal: over.signal };
    const presses = /* @__PURE__ */ new Map();
    let drag = null;
    let release;
    let frame = 0;
    let clickIsOurs = false;
    let tapAt = -Infinity;
    let calledOff = null;
    let keptSelect = null;
    const stop = (ev) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const swallowClick = () => {
      clickIsOurs = true;
      requestAnimationFrame(() => clickIsOurs = false);
    };
    const boxOf = ({ fromX, fromY, x, y }) => {
      const [startX, startY] = [fromX - scrollX, fromY - scrollY];
      return { left: Math.min(startX, x), top: Math.min(startY, y), width: Math.abs(x - startX), height: Math.abs(y - startY) };
    };
    const draw = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (drag?.live) comment.drawing(boxOf(drag));
      });
    };
    const stopWaiting = () => {
      clearTimeout(release);
      release = void 0;
    };
    const end = () => {
      const ended = drag;
      if (!ended) return null;
      drag = null;
      stopWaiting();
      const root = document.documentElement;
      if (keptSelect) root.style.setProperty("user-select", keptSelect);
      else root.style.removeProperty("user-select");
      keptSelect = null;
      if (root.hasPointerCapture(ended.id)) root.releasePointerCapture(ended.id);
      if (!ended.live) return null;
      comment.drawing(null);
      return ended;
    };
    const cancel = () => {
      const id = drag?.id ?? null;
      if (end()) calledOff = id;
    };
    const commit = () => {
      const done = end();
      if (!done) return;
      swallowClick();
      comment.drawn(boxOf(done), done.x, done.y);
    };
    const awaitRelease = () => {
      release ??= setTimeout(() => {
        if (!drag) return;
        if (insideWindow(drag.x, drag.y)) cancel();
        else commit();
      }, RELEASE_WAIT_MS);
    };
    window.addEventListener("pointerdown", (ev) => {
      for (const other of presses.values()) other.alone = false;
      clickIsOurs = false;
      tapAt = -Infinity;
      calledOff = null;
      end();
      const el = ev.target instanceof Element && !comment.leaves(ev.target) ? ev.target : null;
      presses.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, target: el, alone: ev.isPrimary && presses.size === 0, selection: selectionKey() });
      if (!el || ev.pointerType !== "mouse" || ev.button !== 0 || ev.ctrlKey || ev.metaKey || el.closest(EDITABLE) || onScrollbar(ev, el)) return;
      if (!ev.shiftKey && onWords(ev.clientX, ev.clientY, el)) return;
      stop(ev);
      focus();
      drag = { id: ev.pointerId, fromX: ev.clientX + scrollX, fromY: ev.clientY + scrollY, x: ev.clientX, y: ev.clientY, target: el, live: false };
      keptSelect = document.documentElement.style.getPropertyValue("user-select");
      document.documentElement.style.setProperty("user-select", "none");
    }, heard);
    window.addEventListener("pointermove", (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      if (!(ev.buttons & 1)) {
        if (!drag.live) return void end();
        stop(ev);
        drag.x = ev.clientX;
        drag.y = ev.clientY;
        return awaitRelease();
      }
      stop(ev);
      stopWaiting();
      drag.x = ev.clientX;
      drag.y = ev.clientY;
      if (!drag.live) {
        const { width, height } = boxOf(drag);
        if (Math.hypot(width, height) <= STEADY) return;
        drag.live = true;
        try {
          document.documentElement.setPointerCapture(ev.pointerId);
        } catch {
        }
      }
      draw();
    }, heard);
    window.addEventListener("pointerup", (ev) => {
      const press2 = presses.get(ev.pointerId);
      presses.delete(ev.pointerId);
      if (drag?.id === ev.pointerId) {
        const { live } = drag;
        drag.x = ev.clientX;
        drag.y = ev.clientY;
        if (live) {
          stop(ev);
          return commit();
        }
        end();
      }
      if (calledOff === ev.pointerId) {
        calledOff = null;
        stop(ev);
        return swallowClick();
      }
      if (!press2?.target) return;
      const steady = Math.hypot(ev.clientX - press2.x, ev.clientY - press2.y) <= (ev.pointerType === "touch" ? STEADY_TOUCH : STEADY);
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed && selectionKey() !== press2.selection && comment.selected(selection.getRangeAt(0), ev.clientX, ev.clientY)) return swallowClick();
      if (!steady) return swallowClick();
      const tap = ev.pointerType !== "mouse" && press2.alone && ev.button <= 0;
      const clickless = ev.pointerType === "mouse" && ev.button === 0 && !onScrollbar(ev, press2.target) && (!press2.target.isConnected || ev.composedPath().some((node) => node instanceof Element && node.matches(":disabled")));
      if (!tap && !clickless) return;
      tapAt = performance.now();
      comment.press(document.elementFromPoint(press2.x, press2.y), press2.x, press2.y, false);
    }, heard);
    window.addEventListener("pointercancel", (ev) => {
      presses.delete(ev.pointerId);
      if (drag?.id === ev.pointerId) cancel();
    }, heard);
    window.addEventListener("lostpointercapture", (ev) => {
      if (drag?.live && ev.pointerId === drag.id) ev.buttons ? cancel() : awaitRelease();
    }, heard);
    window.addEventListener("blur", (ev) => {
      if (ev.target === window) cancel();
    }, heard);
    window.addEventListener("scroll", (ev) => {
      if (!drag?.live) return;
      if (ev.target === document) draw();
      else if (ev.target instanceof Element && ev.target.contains(drag.target)) cancel();
    }, heard);
    window.addEventListener("keydown", (ev) => {
      if (!drag || ev.key !== "Escape") return;
      stop(ev);
      cancel();
    }, heard);
    window.addEventListener("dragstart", (ev) => {
      if (drag) stop(ev);
    }, heard);
    window.addEventListener("click", (ev) => {
      const el = ev.target instanceof Element ? ev.target : null;
      if (el && comment.leaves(el)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (clickIsOurs) {
        clickIsOurs = false;
        return;
      }
      const byKey = ev.detail === 0;
      if (!byKey && performance.now() - tapAt <= TAP_CLICK_MS) return;
      comment.press(el, ev.clientX, ev.clientY, byKey);
    }, heard);
    return () => {
      end();
      if (frame) cancelAnimationFrame(frame);
      over.abort();
    };
  }

  // packages/server-sdk/src/frame/client/runtime/quotes.ts
  var MOST_QUOTED = 400;
  var LEFT_OUT = " … ";
  var LONG_PIECE = 277;
  var SHORT_PIECE = 120;
  var MIDDLE_PIECE = 154;
  var FEWEST_ITEMS = 3;
  var LAST_WORDS = 40;
  var LONGEST_FIGURE = 24;
  var MOST_KEPT = 512;
  var MOST_COUNTED = 2e5;
  var FIELD = 'input,textarea,select,[contenteditable]:not([contenteditable="false" i]),[role~="textbox"],[role~="searchbox"],[role~="combobox"],[role~="spinbutton"]';
  var NOT_WORDS = "script,style,noscript,template";
  var WORD_CHAR = /[\p{L}\p{M}\p{N}\p{Pc}]/u;
  var RUN_TOGETHER = ["Han", "Hiragana", "Katakana", "Thai", "Lao", "Khmer", "Myanmar", "Hangul", "Arabic", "Hebrew"].map((script) => new RegExp(`\\p{Script_Extensions=${script}}`, "u"));
  function blockOf(node) {
    let el = node.parentElement;
    while (el.parentElement && /^(?:inline|contents|ruby)/.test(getComputedStyle(el).display)) el = el.parentElement;
    return el;
  }
  function runsOf(range) {
    const root = range.commonAncestorContainer;
    if (root.nodeType === 3 && root.parentElement?.closest(FIELD)) return null;
    const runs = [];
    let afterGap = false;
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = root.nodeType === 3 ? root : nodes.nextNode(); node; node = nodes.nextNode()) {
      const holder = node.parentElement;
      if (!holder || !range.intersectsNode(node)) continue;
      const from = node === range.startContainer ? range.startOffset : 0;
      const text = node.data.slice(from, node === range.endContainer ? range.endOffset : void 0);
      if (!text || holder.closest(NOT_WORDS)) continue;
      if (holder.closest(FIELD)) {
        if (text.trim()) return null;
        continue;
      }
      if (holder.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) {
        afterGap ||= !!text.trim();
        continue;
      }
      runs.push({ node, from, text, block: blockOf(node), afterGap: afterGap && runs.length > 0 });
      afterGap = false;
    }
    return runs;
  }
  function oneLine(runs) {
    let text = "";
    let gap = 0;
    let block = null;
    for (const run of runs) {
      if (block && run.block !== block) text += " ";
      if (run.afterGap && !gap) gap = text.trimEnd().length;
      text = (text + run.text).replace(/\s+/g, " ");
      block = run.block;
    }
    return { text: text.trim(), gap };
  }
  function beginning(text, length) {
    if (text.length <= length) return text;
    let end = length;
    if (/[\p{Nd}.,]/u.test(text[end])) while (end > 0 && /[\p{Nd}.,]/u.test(text[end - 1])) end--;
    return text.slice(0, end || length).replace(/[\ud800-\udbff]$/, "").trimEnd();
  }
  function ending(text, length) {
    if (text.length <= length) return text;
    let start = text.length - length;
    if (/[\p{Nd}.,]/u.test(text[start - 1])) while (start < text.length && /[\p{Nd}.,]/u.test(text[start])) start++;
    return text.slice(start).replace(/^[\udc00-\udfff]/, "").trimStart();
  }
  function insideParagraph(run, at) {
    const around = document.createRange();
    around.selectNodeContents(run.block);
    around.setEnd(run.node, at);
    const before = around.toString().trim().length;
    return before > 20 && (run.block.textContent ?? "").trim().length - before > 20;
  }
  function itemsOf(runs, range) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (insideParagraph(first, first.from) || insideParagraph(last, last.from + last.text.length)) return null;
    const root = range.commonAncestorContainer;
    const start = root instanceof Element ? root : root.parentElement;
    const sets = start ? [start, ...Array.from(start.querySelectorAll("tbody,ul,ol"))] : [];
    for (const set of sets) {
      const items = childrenOf(set).filter((item) => range.intersectsNode(item) && item.textContent?.trim());
      const kind = items[0] && `${items[0].localName}.${items[0].classList[0] ?? ""}`;
      if (items.length < FEWEST_ITEMS || items.some((item) => `${item.localName}.${item.classList[0] ?? ""}` !== kind)) continue;
      if (!items.every((item) => item.matches("tr,li") || item.childElementCount > 1)) continue;
      const first2 = runs.findIndex((run) => items[0].contains(run.node));
      const lead = oneLine(runs.slice(0, Math.max(0, first2))).text;
      const after = runs.filter((run) => !set.contains(run.node) && items[0].compareDocumentPosition(run.node) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (first2 >= 0 && lead.length <= 60 && oneLine(after).text.length <= 20) return { items, lead };
    }
    return null;
  }
  function itemBeginnings(items, runs, limit) {
    const rows = items.map((item) => {
      const own = runs.filter((run) => item.contains(run.node));
      const cells = /* @__PURE__ */ new Map();
      for (const run of own) cells.set(run.block, [...cells.get(run.block) ?? [], run]);
      return { words: oneLine(own).text, cells: [...cells.values()].map((cell) => oneLine(cell).text) };
    });
    const most = Math.floor(limit / rows.length) - 2;
    for (let length = most; length >= 4; length--) {
      const starts = rows.map((row) => beginning(row.words, length));
      if (new Set(starts).size <= rows.length * 0.75 || starts.some((start) => !start)) return "";
      const lines = rows.map((row, i) => {
        let told = 0;
        const figures = row.cells.filter((cell) => {
          told += cell.length + 1;
          return told - 1 > starts[i].length && cell.length <= LONGEST_FIGURE && /\p{Nd}/u.test(cell);
        });
        return [starts[i], ...figures].join("…");
      });
      const out = `${lines.join("… ")}…`;
      if (out.length <= limit) return out;
    }
    return "";
  }
  function quoteOf(range) {
    const runs = runsOf(range);
    if (!runs) return null;
    const { text, gap } = oneLine(runs);
    if (text.length <= MOST_QUOTED) return text;
    const list = itemsOf(runs, range);
    const count = list ? `[${list.items.length} items selected]${LEFT_OUT}` : "";
    if (list) {
      const lead = list.lead && `${list.lead}… `;
      const last = ` ${count}${ending(text, LAST_WORDS)}`;
      const starts = itemBeginnings(list.items, runs, MOST_QUOTED - lead.length - last.length);
      if (starts) return lead + starts + last;
    }
    const middle = Math.max(0, gap - MIDDLE_PIECE / 2);
    if (middle + MIDDLE_PIECE <= LONG_PIECE) return `${beginning(text, LONG_PIECE)}${LEFT_OUT}${count}${ending(text, SHORT_PIECE - count.length)}`;
    const start = `${beginning(text, SHORT_PIECE)}${LEFT_OUT}`;
    if (middle >= text.length - LONG_PIECE) return `${start}${count}${ending(text, LONG_PIECE - count.length)}`;
    return `${start}${beginning(ending(text, text.length - middle), MIDDLE_PIECE)}${LEFT_OUT}${count}${ending(text, SHORT_PIECE - count.length)}`;
  }
  function patternOf(words) {
    const space = "[\\s\\p{Cf}]+";
    const literal = (part) => Array.from(part, (char) => /[\p{P}\p{S}]/u.test(char) ? `\\u{${char.codePointAt(0).toString(16)}}` : char).join("");
    const parts = words.split(new RegExp(space, "u")).filter(Boolean);
    return parts.length ? new RegExp(parts.map(literal).join(space), "gu") : null;
  }
  function withinWord(text, at) {
    const beside = [text.charAt(at - 1), text.charAt(at)];
    return beside.every((char) => WORD_CHAR.test(char) && !RUN_TOGETHER.some((script) => script.test(char)));
  }
  function placeAmong(range, el) {
    if ((el.textContent ?? "").length > MOST_COUNTED) return null;
    const all = document.createRange();
    all.selectNodeContents(el);
    const pattern = patternOf(range.toString());
    const selected = runsOf(range)?.find((run) => run.text.trim());
    if (!pattern || !selected) return null;
    let text = "";
    let at = -1;
    let block = null;
    for (const run of runsOf(all) ?? []) {
      if (block && run.block !== block) text += "\n";
      if (run.node === selected.node) at = text.length + selected.from + selected.text.search(/\S/);
      text += run.text;
      block = run.block;
    }
    const places = [...text.matchAll(pattern)].map((match) => ({ at: match.index, whole: !withinWord(text, match.index) && !withinWord(text, match.index + match[0].length) }));
    const own = places.find((place) => place.at === at);
    if (!own) return null;
    const counted = own.whole ? places.filter((place) => place.whole) : places;
    return counted.length > 1 ? [counted.indexOf(own) + 1, counted.length] : null;
  }
  function keep(range, el) {
    const text = range.toString();
    if (!text.trim() || text.length > MOST_KEPT) return null;
    const before = document.createRange();
    before.selectNodeContents(el);
    before.setEnd(range.startContainer, range.startOffset);
    return { text, start: before.toString().length };
  }
  function readKept(value) {
    if (typeof value !== "object" || value === null) return null;
    const { text, start } = value;
    return typeof text === "string" && text.trim() && text.length <= MOST_KEPT && typeof start === "number" && start >= 0 ? { text, start } : null;
  }
  function findKept(kept, el) {
    const words = el.textContent ?? "";
    let best = -1;
    for (let at = words.indexOf(kept.text); at >= 0; at = words.indexOf(kept.text, at + 1)) {
      if (best < 0 || Math.abs(at - kept.start) < Math.abs(best - kept.start)) best = at;
    }
    if (best < 0) return null;
    const range = document.createRange();
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let passed = 0;
    let started = false;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const next = passed + node.length;
      if (!started && best < next) {
        range.setStart(node, best - passed);
        started = true;
      }
      if (started && best + kept.text.length <= next) {
        range.setEnd(node, best + kept.text.length - passed);
        return range;
      }
      passed = next;
    }
    return null;
  }

  // packages/server-sdk/src/frame/client/runtime/screens.ts
  var NAVIGATION = "nav,aside,[role=navigation],[role=complementary],[role=tablist]";
  var CONTROLS = "a,button,[role=tab],[role=button],[role=menuitem]";
  var SELECTED = /(?:^|[-_])(?:active|selected|current)(?:$|[-_])/i;
  var FEWEST_ITEMS2 = 3;
  var MOST_ITEMS = 20;
  var MOST_CHARS = 60;
  var letters = (el) => (el?.textContent ?? "").replace(/[^\p{L}]+/gu, " ").trim().toLowerCase().slice(0, MOST_CHARS);
  function viewOf(hash) {
    let name = hash.slice(1).split("?")[0];
    try {
      name = decodeURIComponent(name);
    } catch {
    }
    return !name || /^comment-|[=&]/.test(name) || document.getElementById(name) || document.getElementsByName(name).length ? "" : name.slice(0, 128);
  }
  var isSelected = (el) => ["page", "step", "true"].includes(el.getAttribute("aria-current") ?? "") || el.getAttribute("aria-selected") === "true" || SELECTED.test(el.getAttribute("data-state") ?? "") || Array.from(el.classList).some((name) => SELECTED.test(name));
  function selectedItem() {
    for (const nav of document.querySelectorAll(NAVIGATION)) {
      const lists = /* @__PURE__ */ new Map();
      for (const control of nav.querySelectorAll(CONTROLS)) {
        let item = control;
        while (item.parentElement && item.parentElement !== nav && childrenOf(item.parentElement).length === 1) item = item.parentElement;
        if (item.parentElement) lists.set(item.parentElement, [...lists.get(item.parentElement) ?? [], item]);
      }
      for (const items of lists.values()) {
        const chosen = items.filter((item) => isSelected(item) || isSelected(item.querySelector(CONTROLS) ?? item));
        if (items.length >= FEWEST_ITEMS2 && items.length <= MOST_ITEMS && chosen.length === 1 && isSeen(chosen[0])) return letters(chosen[0]);
      }
    }
    return "";
  }
  function screenNow() {
    const view = viewOf(location.hash);
    const heading = letters(Array.from(document.querySelectorAll("h1,h2,h3,[role=heading]")).find((el) => letters(el) && isSeen(el)));
    const item = selectedItem();
    return { ...view ? { view } : {}, ...heading ? { heading } : {}, ...item ? { item } : {} };
  }
  function readScreen(value) {
    if (typeof value !== "object" || value === null) return null;
    const out = {};
    for (const key of ["view", "heading", "item"]) {
      const part = value[key];
      if (typeof part === "string" && part && part.length <= 128) out[key] = part;
    }
    return Object.keys(out).length ? out : null;
  }
  function isOtherScreen(made, now) {
    if ((made.view ?? "") !== (now.view ?? "")) return true;
    return !!made.item && !!now.item && made.item !== now.item && made.heading !== now.heading;
  }

  // packages/server-sdk/src/frame/client/runtime/words.ts
  var MOST_CHARS2 = 4096;
  var FEWEST_CHARS = 8;
  var RUN = 4;
  var SAME_WORDS = 20;
  var MUCH_CLOSER = 10;
  var MOST_ELEMENTS = 4096;
  var MOST_SEARCHED_CHARS = 262144;
  var SEARCH_PAUSE_MS = 500;
  var LONGEST_PAUSE_MS = 8e3;
  var PRINT_LENGTH = 16;
  var OWN_ID = /^#[\w-]+$/;
  var FNV_PRIME = 16777619;
  var PRINT_SEEDS = [16777619, 2166136261];
  function printOf(text) {
    const words = text.slice(0, MOST_CHARS2).replace(/\s+/g, " ").trim();
    if (words.length < FEWEST_CHARS) return "";
    return PRINT_SEEDS.map((seed) => {
      const votes = new Array(32).fill(0);
      for (let end = RUN; end <= words.length; end++) {
        let hash = seed;
        for (let i = end - RUN; i < end; i++) hash = Math.imul(hash ^ words.charCodeAt(i), FNV_PRIME);
        for (let bit = 0; bit < 32; bit++) votes[bit] += hash & 1 << bit ? 1 : -1;
      }
      const bits = votes.reduce((sum, vote, bit) => vote > 0 ? sum | 1 << bit : sum, 0);
      return (bits >>> 0).toString(16).padStart(8, "0");
    }).join("");
  }
  function bitsApart(a, b) {
    if (a.length !== 16 || b.length !== 16) return Infinity;
    let apart = 0;
    for (const at of [0, 8]) {
      for (let diff = parseInt(a.slice(at, at + 8), 16) ^ parseInt(b.slice(at, at + 8), 16); diff; diff &= diff - 1) apart++;
    }
    return apart;
  }
  function markOf(el) {
    const print = printOf(el.textContent ?? "");
    return { tag: el.localName, ...print ? { print } : {} };
  }
  function readMark(value) {
    if (typeof value !== "object" || value === null) return null;
    const { tag, print } = value;
    if (typeof tag !== "string" || !/^[a-z][\w.-]{0,63}$/i.test(tag)) return null;
    return { tag, ...typeof print === "string" && print.length === PRINT_LENGTH && !/[^\da-f]/.test(print) ? { print } : {} };
  }
  function betterPlace(here, others) {
    const near = here.apart <= SAME_WORDS;
    const equal = others.filter((other) => other.apart === 0);
    if (equal.length === 1 && !OWN_ID.test(here.path) && !(near && here.home && !here.home.contains(equal[0].el))) return equal[0].el;
    const alike = others.filter((other) => other.apart <= SAME_WORDS);
    return !near && alike.length === 1 && here.apart - alike[0].apart >= MUCH_CLOSER ? alike[0].el : null;
  }
  function query(path) {
    try {
      return document.querySelector(path);
    } catch {
      return null;
    }
  }
  function wordFinder(again) {
    let prints = /* @__PURE__ */ new WeakMap();
    const searches = /* @__PURE__ */ new Map();
    let timer;
    const printAt = (el) => {
      let print = prints.get(el);
      if (print === void 0) prints.set(el, print = printOf(el.textContent ?? ""));
      return print;
    };
    const lookalikes = (tag, print) => {
      const all = document.getElementsByTagName(tag);
      if (all.length > MOST_ELEMENTS) return [];
      const found = [];
      let chars = MOST_SEARCHED_CHARS;
      for (const el of Array.from(all)) {
        chars -= Math.min(el.textContent?.length ?? 0, MOST_CHARS2);
        if (chars < 0) return [];
        const apart = bitsApart(printAt(el), print);
        if (apart <= SAME_WORDS && !el.closest("[data-uncommentable]")) found.push({ el, apart });
      }
      return found;
    };
    const search = (tag, print) => {
      const key = `${tag} ${print}`;
      const last = searches.get(key);
      const now = performance.now();
      if (last && (!last.stale || now < last.at + last.pause)) {
        if (last.stale) timer ??= setTimeout(() => (timer = void 0, again()), last.at + last.pause - now);
        return last.others.filter((other) => other.el.isConnected);
      }
      const others = lookalikes(tag, print);
      const same = !!last && last.others.length === others.length && last.others.every((other, i) => other.el === others[i].el);
      searches.set(key, { others, at: now, pause: same ? Math.min(last.pause * 2, LONGEST_PAUSE_MS) : SEARCH_PAUSE_MS, stale: false });
      return others;
    };
    return {
      /** The page's text or elements changed. */
      changed: () => {
        prints = /* @__PURE__ */ new WeakMap();
        for (const last of searches.values()) last.stale = true;
      },
      /** The element an anchor's path and mark are of now: at its path, or where its words went; null when neither is there. */
      find: (path, mark) => {
        const el = query(path);
        if (!mark) return el;
        const here = el?.localName === mark.tag ? el : null;
        if (!mark.print || here === document.body) return here;
        const apart = here ? bitsApart(printAt(here), mark.print) : Infinity;
        if (apart === 0 || apart <= SAME_WORDS && OWN_ID.test(path)) return here;
        const id = /^#[\w-]+/.exec(path)?.[0];
        const other = betterPlace({ apart, path, home: id ? query(id) : null }, search(mark.tag, mark.print).filter((found) => found.el !== here));
        if (other) return other;
        return apart <= SAME_WORDS || here?.closest("[data-comment-live]") ? here : null;
      },
      stop: () => {
        clearTimeout(timer);
        timer = void 0;
        searches.clear();
        prints = /* @__PURE__ */ new WeakMap();
      }
    };
  }

  // packages/server-sdk/src/frame/client/runtime.ts
  (() => {
    "use strict";
    const w = window;
    function isRecord(value) {
      return value !== null && typeof value === "object";
    }
    if (w.openArtifacts && w.openArtifacts.__openArtifactsFrame) return;
    const boot = w.__OPEN_ARTIFACTS_FRAME || {};
    const SHELL = boot.shellOrigin || "";
    const parentWin = window.parent;
    const framed = !!SHELL && !!parentWin && parentWin !== window;
    const INIT_TIMEOUT_MS = 1e4;
    const INIT_PARSING_LIMIT_MS = 35e3;
    const WANT_TIMEOUT_MS = 1e4;
    const ACKED_MS = 9e5;
    const BUDGET_MAX_MS = 6e5;
    const REWIRED_MESSAGE = "may not have run: the artifact was updated before this call was answered";
    const SAMPLE_SRC = "/_runtime/open-artifacts-sample.js";
    const SAMPLE_LOAD_MS = 15e3;
    const MCP_SRC = "/_runtime/open-artifacts-mcp.js";
    const PAGE_SRC = "/_runtime/open-artifacts-page.js";
    const BEHAVIOR_WAIT_MS = 1e3;
    const MAX_BEHAVIOR_TRIES = 4;
    const SAMPLE_MAX_EARLY = 6;
    const grants = Array.isArray(boot.grants) ? boot.grants.slice() : [];
    const stubs = Array.isArray(boot.stubs) ? boot.stubs.slice() : [];
    const TIMEOUTS = {
      downloads: [15e4, "unavailable", 0],
      assets: [13e4, "upstream_error", ACKED_MS],
      user: [2e4, null, 0],
      artifact: [13e4, "upstream_error", 0],
      comments: [13e4, "upstream_error", ACKED_MS],
      permissions: [13e4, "upstream_error", ACKED_MS],
      room: [13e4, "upstream_error", 0],
      db: [13e4, "unavailable", 0],
      // Only its permission methods go through call(): `request` waits for the person once the shell acks it.
      sample: [13e4, "upstream_error", ACKED_MS],
      // Only its permission state goes through call(); client/mcp.ts carries the rest.
      mcp: [7e4, "upstream_error", 0],
      // `resolve`: the inner shell asks frame-host which artifact a link names.
      embed: [2e4, "upstream_error", 0],
      // A call is acked at once (it may wait for the person, and run ten minutes); its progress keeps it alive.
      media: [13e4, "upstream_error", ACKED_MS],
      // `info`: frame-host asks the daemon, which asks the artifact's own type.
      artifacts: [2e4, "upstream_error", 0]
    };
    const PREFIX = { media: "g", mcp: "c", sample: "a", downloads: "d", assets: "e", permissions: "p", user: "u", artifact: "s", room: "r", comments: "k", db: "b", embed: "m", artifacts: "o" };
    const ACTIVATED = { "permissions.request": true, "sample.request": true, "sample.manage": true, "room.sendToAgentSession": true, "artifacts.open": true };
    let seq = 0;
    const salt = new Uint32Array(1);
    const pending = /* @__PURE__ */ new Map();
    let init = null;
    let initDone = false;
    let initWaiters = [];
    let brokerGen;
    const configs = /* @__PURE__ */ Object.create(null);
    function post(msg, activation = false) {
      if (!framed) return;
      try {
        if (activation) parentWin.postMessage(msg, { targetOrigin: SHELL, includeUserActivation: true });
        else parentWin.postMessage(msg, SHELL);
      } catch {
      }
    }
    function frameError(code, message, extra, name) {
      const err = Object.assign(new Error(typeof message === "string" && message ? message : String(code || "error")), {
        name: name || "FrameError",
        code: typeof code === "string" && code ? code : "upstream_error"
      });
      if (isRecord(extra)) for (const k of Object.keys(extra)) {
        if (k !== "message" && k !== "name" && k !== "stack" && k !== "code") Reflect.set(err, k, extra[k]);
      }
      return err;
    }
    function whenInit() {
      if (initDone) return Promise.resolve(init);
      return new Promise((resolve) => initWaiters.push(resolve));
    }
    function finishInit(packet) {
      if (initDone) return;
      initDone = true;
      if (packet) {
        if (typeof packet.brokerGen === "number") brokerGen = packet.brokerGen;
        const { hostKeys, hostVisible, hostShown, inFront, asked } = packet;
        w.__openArtifactsShellInit = { hostKeys, hostVisible, hostShown, inFront, asked };
        const grants2 = /* @__PURE__ */ new Set();
        if (isRecord(packet.capabilities)) {
          for (const [name, grant] of Object.entries(packet.capabilities)) {
            if (!grant) continue;
            grants2.add(name);
            configs[name] = isRecord(grant) && isRecord(grant.config) ? grant.config : {};
          }
        }
        init = {
          client: typeof packet.client === "string" ? packet.client : void 0,
          grants: grants2,
          usable: Array.isArray(packet.usable) ? packet.usable.filter((name) => typeof name === "string") : [],
          capBudgets: isRecord(packet.capBudgets) ? packet.capBudgets : {},
          capWants: packet.capWants === true
        };
        shimDevices();
        if (isRecord(packet.embed) && packet.embed.embedded === true) startEmbedded(packet.embed.input, packet.embed.host);
        else if (packet.measureCard === true) {
          measureCard = true;
          followHeight();
        }
      }
      const list = initWaiters;
      initWaiters = [];
      for (const fn of list) fn(init);
    }
    function timeoutOf(cap, method) {
      const t = TIMEOUTS[cap] || [13e4, "upstream_error", 0];
      const methods = init?.capBudgets[cap];
      const budget = isRecord(methods) ? methods[method] : void 0;
      if (typeof budget === "number" && budget > 0) return [Math.min(budget, BUDGET_MAX_MS) + 2e3, t[1]];
      return [t[0], t[1]];
    }
    function arm(id, p, ms, code) {
      if (p.timer) clearTimeout(p.timer);
      p.timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        if (code === null) p.resolve(null);
        else p.reject({ code, message: `${p.cap}.${p.method} did not answer in time.` });
      }, ms);
    }
    function call(cap, method, arg, errorName, transfer, hooks) {
      if (!framed) return Promise.reject(frameError("unavailable", "This page is not inside its frame shell.", null, errorName));
      return new Promise((resolve, reject) => {
        crypto.getRandomValues(salt);
        const id = `${PREFIX[cap] || "x"}${salt[0].toString(36)}.${++seq}`;
        hooks?.onId?.(id);
        const p = {
          cap,
          method,
          resolve: (v) => {
            if (p.timer) clearTimeout(p.timer);
            resolve(v);
          },
          reject: (reason) => {
            const e = isRecord(reason) ? reason : void 0;
            if (p.timer) clearTimeout(p.timer);
            if (boot.debug) post({ __open_artifacts_console: true, level: "warn", text: `${cap}.${method} → ${e && e.code || "error"}: ${e && e.message || ""}` });
            reject(frameError(e && e.code, e && e.message, e, errorName));
          },
          timer: null,
          ...hooks?.onProgress ? { onProgress: hooks.onProgress } : {}
        };
        pending.set(id, p);
        const [ms, code] = timeoutOf(cap, method);
        arm(id, p, ms, code);
        const msg = { __frame_cap: true, cap, id, method, args: [arg] };
        if (brokerGen !== void 0) msg.brokerGen = brokerGen;
        if (cap === "assets") msg.holds = true;
        const activation = cap === "comments" || ACTIVATED[`${cap}.${method}`] === true;
        try {
          const options = { targetOrigin: SHELL };
          if (transfer && transfer.length) options.transfer = transfer;
          if (activation) options.includeUserActivation = true;
          parentWin.postMessage(msg, options);
        } catch (e) {
          pending.delete(id);
          p.reject({ code: "invalid_argument", message: String(e?.message || e) });
        }
      });
    }
    const dbSubs = /* @__PURE__ */ new Map();
    const roomHandlers = /* @__PURE__ */ new Map();
    const peerHandlers = /* @__PURE__ */ new Set();
    const connHandlers = /* @__PURE__ */ new Set();
    const wants = /* @__PURE__ */ new Map();
    const sampleRoutes = /* @__PURE__ */ new Map();
    let anchorSerial = 0;
    let anchors = null;
    let commentsMode = false;
    let commentsOffered = false;
    window.addEventListener("message", (ev) => {
      if (ev.source !== parentWin || ev.origin !== SHELL) return;
      const d = ev.data;
      if (!isRecord(d)) return;
      if (isRecord(d.__frame_init)) return finishInit(d.__frame_init);
      const sampleRoute = typeof d.id === "string" ? sampleRoutes.get(d.id) : void 0;
      if (sampleRoute && (d.__frame_cap_r === true || d.__frame_cap_ack === true || d.__frame_cap_p === true)) return sampleRoute(d);
      if (d.__frame_mcp_watch === true) return void mcpModule?.watchEvent(d);
      if (d.__frame_cap_p === true) {
        const p = typeof d.id === "string" ? pending.get(d.id) : void 0;
        if (!p || typeof d.id !== "string") return;
        const t = TIMEOUTS[p.cap];
        if (p.acked && p.cap === "media" && t && t[2]) arm(d.id, p, t[2], t[1]);
        else arm(d.id, p, ...timeoutOf(p.cap, p.method));
        if (p.onProgress && d.p !== void 0) {
          try {
            p.onProgress(d.p);
          } catch (e) {
            setTimeout(() => {
              throw e;
            });
          }
        }
        return;
      }
      if (d.__frame_cap_r === true) {
        if (typeof d.id !== "string") return;
        const p = pending.get(d.id);
        if (!p) return;
        pending.delete(d.id);
        if (d.error != null) p.reject(d.error);
        else p.resolve(d.result);
        return;
      }
      if (d.__frame_cap_ack === true) {
        if (typeof d.id !== "string") return;
        const p = pending.get(d.id);
        const t = p && TIMEOUTS[p.cap];
        if (p && t && t[2]) {
          p.acked = true;
          arm(d.id, p, t[2], t[1]);
        }
        return;
      }
      if (d.__frame_cap_rewired === true) return onRewired(d);
      if (d.__frame_cap_grant === true) {
        if (typeof d.cap !== "string") return;
        const fn = wants.get(d.cap === "self" ? "artifact" : d.cap);
        if (fn) fn(d);
        return;
      }
      if (d.__frame_db_ev === true) {
        if (typeof d.sub !== "string") return;
        const sub = dbSubs.get(d.sub);
        if (sub) sub.deliver(d);
        return;
      }
      if (d.__frame_room_ev === true) return onRoomEvent(d);
      if (d.__frame_embed_input === true) return onEmbedInput(d.input);
      if (d.__frame_embed_event === true) return onOverlayEvent(d);
      if (d.__frame_hot_capture === true) return onHotCapture(d);
      if (d.__frame_hot_update === true) return onHotUpdate(d);
      if (d.__open_artifacts_comments === true) onCommentsEvent(d);
      if (d.__frame_comments === true) commentsOffered = d.available === true;
    });
    function onRewired(d) {
      const changed = typeof d.brokerGen === "number" && brokerGen !== void 0 && d.brokerGen !== brokerGen;
      if (typeof d.brokerGen === "number") brokerGen = d.brokerGen;
      const caps = Array.isArray(d.caps) && d.caps.every((c) => typeof c === "string") ? d.caps : null;
      const gone = (cap) => !!caps && caps.indexOf(cap) < 0 && !(cap === "artifact" && caps.indexOf("self") >= 0);
      for (const [id, p] of [...pending]) {
        if (gone(p.cap) && p.cap === "db") {
          pending.delete(id);
          p.reject({ code: "revoked", message: "The document store is no longer available to this artifact." });
        } else if (changed && !(p.cap === "artifact" && p.method === "publish")) {
          pending.delete(id);
          if (p.cap === "user") p.resolve(null);
          else p.reject({ code: p.cap === "db" || p.cap === "downloads" ? "unavailable" : "upstream_error", message: REWIRED_MESSAGE });
        }
      }
      if (gone("db")) for (const s of [...dbSubs.values()]) s.revoke();
      else if (changed) for (const s of dbSubs.values()) s.resubscribe();
      if (gone("room")) {
        connected = false;
        for (const fn of connHandlers) safely(fn, false);
      }
      if (changed || gone("sample")) sampleModule?.rewired(REWIRED_MESSAGE);
      if (changed || gone("mcp")) mcpModule?.rewired(REWIRED_MESSAGE, gone("mcp"));
    }
    function connect() {
      if (!framed) return finishInit(null);
      let tries = 0;
      const tick = () => {
        if (initDone) return;
        post({ __frame_connect: true, contract: boot.contract, key: boot.key });
        if (document.readyState === "loading" && !initWaiters.length && performance.now() < INIT_PARSING_LIMIT_MS) tries = 0;
        if (++tries * 400 < INIT_TIMEOUT_MS) setTimeout(tick, 400);
        else finishInit(null);
      };
      tick();
    }
    function safely(fn, ...args) {
      try {
        fn(...args);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    }
    const SEG = /^[A-Za-z0-9_\-.~:@+]+$/;
    const enc = new TextEncoder();
    function segsOf(path, kind) {
      if (typeof path !== "string") throw new TypeError("A db path is a string.");
      const t = path;
      if (!t) throw new TypeError("An empty db path.");
      if (enc.encode(t).length > 1e3) throw new TypeError("A db path is at most 1000 bytes.");
      const segs = t.split("/");
      if (segs.length > 16) throw new TypeError("A db path has at most 16 segments.");
      for (const s of segs) {
        if (!SEG.test(s) || s === "." || s === ".." || enc.encode(s).length > 200) throw new TypeError(`Bad db path segment ${JSON.stringify(s)}.`);
      }
      if (kind === "doc" && segs.length % 2 !== 0) throw new TypeError(`${t} names a collection, not a document.`);
      if (kind === "collection" && segs.length % 2 !== 1) throw new TypeError(`${t} names a document, not a collection.`);
      return segs;
    }
    const clone = (value) => value === void 0 ? value : JSON.parse(JSON.stringify(value));
    function fieldOf(data, field) {
      let value = data;
      for (const key of String(field).split(".")) {
        if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return void 0;
        value = value[key];
      }
      return value;
    }
    const META = Object.freeze({ fromCache: false, hasPendingWrites: false });
    function freezeData(value) {
      if (value && typeof value === "object" && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) freezeData(child);
        Object.freeze(value);
      }
      return value;
    }
    function sameData(left, right) {
      if (left === right) return true;
      if (Array.isArray(left) || Array.isArray(right)) {
        return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, i) => sameData(item, right[i]));
      }
      if (!isRecord(left) || !isRecord(right)) return false;
      const keys = Object.keys(left);
      return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && sameData(left[key], right[key]));
    }
    function docSnap(ref, data) {
      const value = freezeData(data);
      return Object.freeze({
        id: ref.id,
        ref,
        exists: data !== void 0,
        metadata: META,
        data: () => value,
        get: (field) => fieldOf(value, field)
      });
    }
    const dbCall = (method, arg) => call("db", method, arg, "DbError");
    function droppedByJson(value) {
      if (typeof value !== "object" || value === null) return "";
      const kind = Object.prototype.toString.call(value).slice(8, -1);
      if (/^(Object|Array|String|Number|Boolean)$/.test(kind)) return "";
      return ArrayBuffer.isView(value) || Object.keys(value).length === 0 ? kind : "";
    }
    function dbSave(method, data, arg) {
      let lost = "";
      try {
        const text = JSON.stringify(data, (_field, value) => {
          lost ||= droppedByJson(value);
          return value;
        });
        if (!lost) return dbCall(method, arg(data === void 0 ? data : JSON.parse(text)));
      } catch (error) {
        lost = error instanceof Error ? error.message : String(error);
      }
      return Promise.reject(frameError("invalid_argument", `Document data must be plain JSON data (${lost}).`, null, "DbError"));
    }
    function observer(next, error) {
      const handler = typeof next === "function" ? next : next?.next?.bind(next);
      if (typeof handler !== "function") throw new TypeError("onSnapshot needs a callback.");
      const onError = typeof next === "object" ? next?.error?.bind(next) : error;
      return { next: handler, error: onError ?? ((reason) => {
        throw reason;
      }) };
    }
    function subscribe(kind, path, spec, onData, onError) {
      const id = `sub${++seq}`;
      let active = true;
      let generation = 0;
      const stop = () => {
        if (!active) return;
        active = false;
        if (dbSubs.delete(id)) dbCall("unsubscribe", { sub: id }).catch(() => {
        });
      };
      const fail = (error) => {
        if (!active) return;
        stop();
        safely(onError, error);
      };
      if (dbSubs.size >= 64) {
        queueMicrotask(() => fail(frameError("resource_exhausted", "At most 64 db subscriptions.", null, "DbError")));
        return stop;
      }
      const start = () => {
        const current = ++generation;
        dbCall("subscribe", { sub: id, kind, path, spec }).catch((error) => {
          if (current === generation) fail(error);
        });
      };
      dbSubs.set(id, {
        deliver: (event) => {
          if (event.error) {
            const reason = isRecord(event.error) ? event.error : {};
            fail(frameError(reason.code, reason.message, null, "DbError"));
          } else onData(event);
        },
        resubscribe: start,
        revoke: () => fail(frameError("revoked", "The document store is no longer available to this artifact.", null, "DbError"))
      });
      start();
      return stop;
    }
    let holder = null;
    const holderId = () => holder ||= `tab-${Math.random().toString(36).slice(2, 10)}`;
    function docRef(path) {
      const segs = segsOf(path, "doc");
      const full = segs.join("/");
      const ref = {
        id: segs[segs.length - 1],
        path: full,
        get parent() {
          return collectionRef(segs.slice(0, -1).join("/"));
        },
        collection: (sub) => collectionRef(`${full}/${sub}`),
        get: () => dbCall("get", { path: full }).then((r) => docSnap(ref, r && r.exists ? r.data : void 0)),
        set: (data, options) => dbSave("set", data, (json) => ({ path: full, data: json, ...options?.merge === true ? { merge: true } : {} })).then(() => {
        }),
        update: (data) => dbSave("update", data, (json) => ({ path: full, data: json })).then(() => {
        }),
        delete: () => dbCall("delete", { path: full }).then(() => {
        }),
        acquire: (opts) => {
          const o = opts || {};
          return dbSave("acquire", o.data, (data) => ({ path: full, options: { holder: o.holder || holderId(), ttlMs: o.ttlMs === void 0 ? 3e4 : o.ttlMs, data } }));
        },
        release: (h) => dbCall("release", { path: full, holder: h || holderId() }),
        onSnapshot: (next, error) => {
          const o = observer(next, error);
          let previous;
          return subscribe("doc", full, null, (d) => {
            const data = d.exists && isDocumentData(d.data) ? d.data : void 0;
            if (!previous || !sameData(previous.data(), data)) {
              previous = docSnap(ref, data);
              o.next(previous);
            }
          }, o.error);
        }
      };
      return ref;
    }
    function isDocumentData(value) {
      return isRecord(value) && !Array.isArray(value);
    }
    function isDbRow(value) {
      return isRecord(value) && typeof value.id === "string" && isDocumentData(value.data);
    }
    function querySnapshot(path, rows, previous) {
      const old = new Map(previous?.map((doc) => [doc.id, doc]));
      const next = Object.freeze(rows.map(({ id, data }) => {
        const doc = old.get(id);
        return doc && sameData(data, doc.data()) ? doc : docSnap(docRef(`${path}/${id}`), data);
      }));
      const retained = new Set(next.map((doc) => doc.id));
      const order = previous?.map((doc) => doc.id) ?? [];
      const changes = [];
      for (let i = order.length - 1; i >= 0; i--) {
        const id = order[i];
        if (retained.has(id)) continue;
        changes.push(Object.freeze({ type: "removed", doc: old.get(id), oldIndex: i, newIndex: -1 }));
        order.splice(i, 1);
      }
      next.forEach((doc, newIndex) => {
        const oldIndex = order[newIndex] === doc.id ? newIndex : order.indexOf(doc.id, newIndex);
        if (oldIndex === newIndex && old.get(doc.id) === doc) return;
        if (oldIndex >= 0) order.splice(oldIndex, 1);
        order.splice(newIndex, 0, doc.id);
        changes.push(Object.freeze({ type: oldIndex === -1 ? "added" : "modified", doc, oldIndex, newIndex }));
      });
      const frozenChanges = Object.freeze(changes);
      return Object.freeze({
        docs: next,
        size: next.length,
        empty: next.length === 0,
        metadata: META,
        forEach: (fn, thisArg) => next.forEach(fn, thisArg),
        docChanges: () => frozenChanges
      });
    }
    const OPS = ["==", "!=", "<", "<=", ">", ">=", "in", "not-in", "array-contains"];
    function query2(path, spec) {
      return {
        where: (field, op, value) => {
          if (OPS.indexOf(op) < 0) throw new TypeError(`where(): unknown operator ${op}`);
          return query2(path, { ...spec, where: (spec.where || []).concat([{ field: String(field), op, value: clone(value) }]) });
        },
        orderBy: (field, dir) => {
          if (spec.orderBy) throw new TypeError("One orderBy() per query.");
          return query2(path, { ...spec, orderBy: { field: String(field), dir: dir === "desc" ? "desc" : "asc" } });
        },
        limit: (n) => {
          if (!Number.isInteger(n) || n < 1 || n > 1e3) throw new TypeError("limit() takes 1 to 1000.");
          return query2(path, { ...spec, limit: n });
        },
        get: () => dbCall("query", { path, spec }).then((r) => querySnapshot(path, r && r.docs || [], null)),
        onSnapshot: (next, error) => {
          const o = observer(next, error);
          let prev = null;
          return subscribe(
            "query",
            path,
            spec,
            (d) => {
              const docs = d.docs || [];
              if (!Array.isArray(docs) || !docs.every(isDbRow)) return;
              const snap = querySnapshot(path, docs, prev);
              const first = prev === null;
              prev = snap.docs;
              if (first || snap.docChanges().length) o.next(snap);
            },
            o.error
          );
        }
      };
    }
    function collectionRef(path) {
      const segs = segsOf(path, "collection");
      const full = segs.join("/");
      const collection = Object.assign(query2(full, {}), { id: segs[segs.length - 1], path: full });
      const withParent = Object.defineProperty(
        collection,
        "parent",
        { get: () => segs.length > 1 ? docRef(segs.slice(0, -1).join("/")) : null }
      );
      return Object.assign(withParent, {
        doc(id) {
          const key = id === void 0 ? Array.from(crypto.getRandomValues(new Uint8Array(20)), (byte) => (byte % 36).toString(36)).join("") : id;
          if (typeof key !== "string" || !SEG.test(key)) throw new TypeError("A document id must be one path segment.");
          return docRef(`${full}/${key}`);
        },
        add: (data) => dbSave("add", data, (json) => ({ path: full, data: json })).then((r) => docRef(r.path))
      });
    }
    const network = {
      async origins() {
        await whenInit();
        const origins = configs.network?.origins;
        return Array.isArray(origins) && origins.every((value) => typeof value === "string") ? [...origins] : [];
      }
    };
    const db = {
      collection: (path) => collectionRef(path),
      doc: (path) => docRef(path)
    };
    function bytesToB64(bytes) {
      let out = "";
      for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 32768)));
      return btoa(out);
    }
    async function encodeContent(value) {
      if (typeof value === "string") return { text: value };
      if (value instanceof Blob) return { b64: bytesToB64(new Uint8Array(await value.arrayBuffer())), ...value.type ? { contentType: value.type } : {} };
      if (value instanceof ArrayBuffer) return { b64: bytesToB64(new Uint8Array(value)) };
      if (ArrayBuffer.isView(value)) return { b64: bytesToB64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
      throw frameError("invalid_content", "A file is a string, Blob or bytes.");
    }
    const isBytes = (v) => v instanceof Blob || v instanceof ArrayBuffer || ArrayBuffer.isView(v);
    async function publish(files, opts) {
      if (typeof files === "string") return call("artifact", "publish", { html: files, ver: pageVer });
      if (!files || typeof files !== "object") throw frameError("invalid_content", "publish() takes a map of files.");
      const guards = opts && opts.ifMatch && typeof opts.ifMatch === "object" ? opts.ifMatch : null;
      const paths = Object.keys(files);
      if (paths.length < 1 || paths.length > 256) throw frameError("too_large", "publish() takes 1 to 256 paths.");
      const out = {};
      for (const p of paths) {
        const v = files[p];
        const guard = guards && Object.prototype.hasOwnProperty.call(guards, p) ? { ifMatch: guards[p] } : {};
        if (v === null) out[p] = { delete: true, ...guard };
        else if (v && typeof v === "object" && !isBytes(v)) {
          const g = "ifMatch" in v ? { ifMatch: v.ifMatch } : guard;
          if ("delete" in v && v.delete === true) out[p] = { delete: true, ...g };
          else out[p] = { ...await encodeContent("content" in v ? v.content : void 0), ..."contentType" in v && v.contentType ? { contentType: v.contentType } : {}, ...g };
        } else out[p] = { ...await encodeContent(v), ...guard };
      }
      const result = await call("artifact", "publish", { files: out });
      if (result && typeof result.version === "string" && result.version) pageVer = result.version;
      return result;
    }
    const self = {
      get id() {
        const id = configs.artifact?.id;
        return typeof id === "string" && id ? id : boot.id;
      },
      publish,
      sync: () => call("artifact", "sync", {}),
      metadata: (refs) => call("artifact", "metadata", { refs: Array.isArray(refs) ? refs : [refs] }),
      search: (q, o) => call("artifact", "search", { q: String(q || ""), ...o || {} }),
      edit: () => Promise.reject(frameError("capability_disabled", "edit() is for live documents; publish the files instead."))
    };
    const assets = {
      upload: (blob, opts) => {
        if (!(blob instanceof Blob)) return Promise.reject(frameError("invalid_request", "upload() takes a Blob."));
        return call("assets", "upload", { blob, type: opts && opts.type || blob.type || "" });
      },
      list: () => call("assets", "list", {}),
      delete: (ref) => call("assets", "delete", { ref: typeof ref === "object" && ref ? ref.id || ref.url : ref })
    };
    const downloads = {
      save: async (opts) => {
        const o = opts || {};
        const filename = String(o.filename || "download").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 200) || "download";
        const data = o.data;
        const blob = data instanceof Blob ? data : new Blob([typeof data === "string" || data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? data : JSON.stringify(data)]);
        if (await call("downloads", "check", {}) !== true) throw frameError("unavailable", "Could not confirm export permission. Try again.");
        try {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          a.rel = "noopener";
          a.style.display = "none";
          (document.body || document.documentElement).appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 6e4);
          if (typeof o.request === "string") post({ __open_artifacts_export_done: true, request: o.request });
          return Promise.resolve({ status: "saved" });
        } catch (e) {
          return Promise.reject(frameError("unavailable", String(e?.message || e)));
        }
      }
    };
    const samplePermission = (method) => call("sample", method, {}).then(
      (state) => state === "granted" || state === "denied" || state === "prompt" ? state : "prompt",
      () => "unavailable"
    );
    function permissionState(name) {
      if (isDevice(name)) return noDevices() ? Promise.resolve("unavailable") : call("permissions", "state", { device: name }).catch(() => "unavailable");
      if (name === "sample" && grants.indexOf("sample") >= 0) return samplePermission("state");
      if (name.startsWith("mcp:") && grants.indexOf("mcp") >= 0) return mcpPermission(name.slice(4));
      if (grants.indexOf(name === "self" ? "artifact" : name) >= 0) return Promise.resolve("granted");
      const perms = navigator.permissions;
      if (perms && typeof perms.query === "function") {
        return perms.query({ name }).then(
          (s) => s.state,
          () => "unavailable"
        );
      }
      return Promise.resolve("unavailable");
    }
    async function permissionMap(list, request = false) {
      const out = {};
      await Promise.all(list.map(async (n) => out[String(n)] = request && String(n) === "sample" && grants.indexOf("sample") >= 0 ? await samplePermission("request") : await permissionState(String(n))));
      return out;
    }
    function stateOfPermissions(name) {
      if (name !== void 0) return permissionState(String(name));
      const devices = noDevices() ? Promise.resolve({}) : call("permissions", "state", { devices: true }).catch(() => ({}));
      return Promise.all([permissionMap(grants), devices]).then(([rest, device]) => ({ ...rest, ...device }));
    }
    const permissions = {
      state: stateOfPermissions,
      // Of what is not a device, `sample` only when named: a bare request() asks the person about no model.
      request: (names) => {
        const list = names === void 0 ? null : (Array.isArray(names) ? names : [names]).map(String);
        const devices = list && list.filter(isDevice);
        const asked = devices && !devices.length ? Promise.resolve({}) : requestDevices(devices);
        const rest = list ? permissionMap(list.filter((name) => !isDevice(name)), true) : permissionMap(grants);
        return Promise.all([rest, asked]).then(([others, device]) => ({ ...others, ...device }));
      },
      // The Permissions panel, for a page that declares a device to decide about; else the AI models panel, for one that
      // declares `sample`. Nothing else to manage here.
      manage: async () => {
        await whenInit();
        if (declaredDevices()?.declared.some((name) => name !== "screenshare")) return call("permissions", "manage", {}).then(() => void 0);
        return grants.indexOf("sample") >= 0 ? call("sample", "manage", {}).then(() => void 0, () => void 0) : void 0;
      }
    };
    function isDevice(name) {
      return /^(camera|microphone|speech|geolocation|motion|screenshare|midi)$/.test(name);
    }
    function noDevices() {
      return !framed || initDone && !declaredDevices();
    }
    function requestDevices(devices) {
      if (noDevices()) return Promise.resolve(Object.fromEntries((devices ?? []).map((name) => [name, "unavailable"])));
      return call("permissions", "request", { devices });
    }
    function declaredDevices() {
      const devices = configs.permissions?.devices;
      if (!isRecord(devices) || !Array.isArray(devices.declared) || !Array.isArray(devices.delegated)) return null;
      return { declared: devices.declared, delegated: devices.delegated };
    }
    function shimDevices() {
      const devices = declaredDevices();
      if (!devices) return;
      const lacks = (name) => devices.declared.includes(name) && !devices.delegated.includes(name);
      if (lacks("camera") || lacks("microphone")) hookUserMedia(lacks);
      if (lacks("geolocation")) hookLocation();
      if (lacks("midi")) override(navigator, "requestMIDIAccess", () => askFirst(["midi"]));
      if (lacks("speech")) hookSpeech();
      if (lacks("motion")) hookMotion();
    }
    function override(owner, name, replacement) {
      if (!owner || typeof owner[name] !== "function") return;
      Object.defineProperty(owner, name, { value: replacement, configurable: true, writable: true });
    }
    function askFirst(names) {
      return requestDevices(names).then((states) => names.every((name) => states[name] === "granted"), () => false).then((allowed) => new Promise((_, reject) => {
        const refusal = new DOMException("The viewer has not allowed this artifact to use this device.", "NotAllowedError");
        if (allowed) setTimeout(() => reject(refusal), 1e4);
        else reject(refusal);
      }));
    }
    function hookUserMedia(lacks) {
      const media2 = navigator.mediaDevices;
      const open = media2?.getUserMedia?.bind(media2);
      override(media2, "getUserMedia", (wanted) => {
        const asked = [wanted?.video ? "camera" : "", wanted?.audio ? "microphone" : ""].filter(lacks);
        return asked.length ? askFirst(asked) : open(wanted);
      });
    }
    function hookLocation() {
      let watches = 0;
      const locate = (_found, failed) => {
        const no = { code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "User denied Geolocation" };
        askFirst(["geolocation"]).catch(() => failed?.(no));
      };
      override(navigator.geolocation, "getCurrentPosition", locate);
      override(navigator.geolocation, "watchPosition", (found, failed) => {
        locate(found, failed);
        return ++watches;
      });
    }
    function hookSpeech() {
      const kinds = window;
      for (const kind of [kinds.SpeechRecognition, kinds.webkitSpeechRecognition]) {
        override(kind?.prototype, "start", function() {
          const recognizer = this;
          askFirst(["speech"]).catch(() => {
            for (const event of [Object.assign(new Event("error"), { error: "not-allowed" }), new Event("end")]) recognizer.dispatchEvent(event);
          });
        });
      }
    }
    function hookMotion() {
      const listen = window.addEventListener;
      let asked = false;
      override(window, "addEventListener", (type, listener, options) => {
        if (!asked && /^device(motion|orientation|orientationabsolute)$/.test(type)) {
          asked = true;
          askFirst(["motion"]).catch(() => void 0);
        }
        listen.call(window, type, listener, options);
      });
      const kinds = window;
      for (const kind of [kinds.DeviceMotionEvent, kinds.DeviceOrientationEvent]) override(kind, "requestPermission", () => askFirst(["motion"]).catch(() => "denied"));
    }
    const FALLBACK_COLOR = "#c7c9d1";
    const userConfig = async () => {
      await whenInit();
      return configs.user || {};
    };
    let profileCache = null;
    const profile = () => profileCache ||= userConfig().then(
      (c) => c.profile === true ? call("user", "profile", {}).catch(() => {
        profileCache = null;
        return {};
      }) : {}
    );
    const colorOf = (c) => typeof c.color === "string" && /^#[0-9a-f]{6}$/.test(c.color) ? c.color : FALLBACK_COLOR;
    const user = {
      id: () => userConfig().then((c) => typeof c.id === "string" ? c.id : null),
      isOwner: () => userConfig().then((c) => c.owner === true),
      canEdit: () => userConfig().then((c) => c.canEdit === true),
      // Here: with no `can` list, the owner can do anything; otherwise permissions are checked.
      can: (permission) => userConfig().then((c) => Array.isArray(c.can) ? typeof permission === "string" && c.can.indexOf(permission) >= 0 : c.owner === true ? typeof permission === "string" && permission.length > 0 : null),
      me: () => Promise.all([userConfig(), profile(), user.email()]).then(
        ([c, p, email]) => ({ id: typeof c.id === "string" ? c.id : null, name: p?.name ?? "", avatarUrl: p?.avatarUrl ?? null, color: colorOf(c), email, isOwner: c.owner === true, canEdit: c.canEdit === true }),
        () => ({ id: null, name: "", avatarUrl: null, color: FALLBACK_COLOR, email: null, isOwner: false, canEdit: false })
      ),
      name: () => profile().then((p) => p?.name ?? "", () => ""),
      avatarUrl: () => profile().then((p) => p?.avatarUrl ?? null, () => null),
      email: () => userConfig().then((c) => c.email === true ? call("user", "email", {}) : null).catch(() => null),
      profiles: (ids, options) => call("user", "profiles", { ids: Array.isArray(ids) ? ids : [ids], ...options?.roles === true ? { roles: true } : {} }).catch(() => ({})),
      access: (ids) => call("user", "access", { ids: Array.isArray(ids) ? ids : [ids] }).catch(() => ({})),
      search: (q) => call("user", "search", { q: String(q || "") }).catch(() => [])
    };
    let peersNow = [];
    let connected = false;
    function isRoomPeer(value) {
      return isRecord(value) && typeof value.peer === "string" && (value.by === null || typeof value.by === "string") && typeof value.name === "string" && value.kind === "user" && isRecord(value.presence);
    }
    function onRoomEvent(d) {
      if (d.kind === "msg") {
        if (typeof d.topic !== "string" || typeof d.from !== "string" || !(d.by === null || typeof d.by === "string")) return;
        const listeners = roomHandlers.get(d.topic);
        if (!listeners) return;
        const mine = !!init && d.from === init.client;
        const sender = { peer: d.from, by: d.by, isMe: mine, sameTab: mine, kind: "user", guest: false };
        for (const listener of listeners) safely(listener, clone(d.data), { ...sender });
      } else if (d.kind === "peers") {
        const peers = Array.isArray(d.peers) ? d.peers : [];
        peersNow = peers.filter(isRoomPeer).map((peer) => ({ ...peer, isMe: !!init && peer.peer === init.client }));
        for (const fn of peerHandlers) safely(fn, peersNow.slice());
      } else if (d.kind === "connection") {
        connected = !!d.connected;
        for (const fn of connHandlers) safely(fn, connected);
      }
    }
    function makeRoom(prefix) {
      const t = (topic) => prefix + String(topic);
      const sendToAgentSession = (data, opts) => {
        const o = opts || {};
        const report = typeof o.onStatus === "function" ? o.onStatus : () => {
        };
        report("sending");
        return call("room", "sendToAgentSession", { data: clone(data), deliver: o.deliver === "stage" ? "stage" : "send" }).then(
          (r) => {
            report("sent");
            return r;
          },
          (e) => {
            report("failed");
            throw e;
          }
        );
      };
      const canSendToAgentSession = () => call("room", "canSendToAgentSession", {});
      return {
        emit: (topic, data) => call("room", "emit", { topic: t(topic), data: clone(data) }),
        on: (topic, handler) => {
          const key = t(topic);
          if (!roomHandlers.has(key)) roomHandlers.set(key, /* @__PURE__ */ new Set());
          roomHandlers.get(key).add(handler);
          return () => roomHandlers.get(key)?.delete(handler);
        },
        presence: (patch) => call("room", "presence", { patch: clone(patch || {}) }),
        peers: () => peersNow.slice(),
        onPeers: (fn) => {
          peerHandlers.add(fn);
          return () => peerHandlers.delete(fn);
        },
        connected: () => connected,
        onConnection: (fn) => {
          connHandlers.add(fn);
          return () => connHandlers.delete(fn);
        },
        sendToAgentSession,
        canSendToAgentSession,
        // The same two under the names pages written for `window.claude` call. Their check answers with a word, and the
        // send reaches the owner's session without the page leaving, so a true is "available", a false "unavailable".
        // Their `deliver: 'stage'` asks for the text to wait in the chat's input for the person: the wake does that in an
        // app that drafts wakes, and sends it in one that does not, so these sends always go the wake's way. A staged send
        // here would copy the page's data to the clipboard, where the person would paste an object, not a request.
        sendToClaudeSession: (data, opts) => sendToAgentSession(data, { onStatus: (opts || {}).onStatus }),
        canSendToClaudeSession: () => canSendToAgentSession().then((ok) => ok ? "available" : "unavailable"),
        join: (name) => makeRoom(`${prefix}${String(name)}/`)
      };
    }
    const room = makeRoom("");
    function cssPath(start) {
      const parts = [];
      let el = start;
      while (el && el.nodeType === 1 && el !== document.documentElement && parts.length < 12) {
        if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) {
          parts.unshift(`#${el.id}`);
          break;
        }
        let i = 1;
        let sib = el.previousElementSibling;
        for (; sib; sib = sib.previousElementSibling) if (sib.tagName === el.tagName) i++;
        parts.unshift(`${el.tagName.toLowerCase()}:nth-of-type(${i})`);
        el = el.parentElement;
      }
      return parts.join(" > ");
    }
    function anchorBounds(el) {
      const box = el.getBoundingClientRect();
      if (el !== document.body && el !== document.documentElement) return box;
      const separate = document.scrollingElement !== el;
      const padding = getComputedStyle(el).getPropertyValue("--open-artifacts-comment-tail").trim();
      const tail = /^\d+(?:\.\d+)?px$/.test(padding) ? parseFloat(padding) : 0;
      const across = el.scrollWidth - el.clientWidth > 1;
      const down = el.scrollHeight - el.clientHeight > 1;
      return {
        left: separate ? box.left - el.scrollLeft : box.left,
        top: separate ? box.top - el.scrollTop : box.top,
        width: across ? Math.max(el.scrollWidth, box.width) : box.width,
        height: Math.max(0, (down ? Math.max(el.scrollHeight, box.height) : box.height) - tail)
      };
    }
    function anchorFor(el, ev) {
      if (!el || !el.getBoundingClientRect) return { path: "", x: 0.5, y: 0.5 };
      const r = anchorBounds(el);
      const x = ev && r.width ? (ev.clientX - r.left) / r.width : 0.5;
      const y = ev && r.height ? (ev.clientY - r.top) / r.height : 0.5;
      const at = { path: cssPath(el), x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
      return isPageItself(el) ? { ...at, screen: screenNow() } : { ...at, words: markOf(el) };
    }
    const isPageItself = (el) => el === document.body || el === document.documentElement;
    function labelFor(el) {
      const text = String(el && (el.getAttribute("aria-label") || el.textContent) || "").replace(/\s+/g, " ").trim();
      return text ? text.slice(0, 80) : el ? el.tagName.toLowerCase() : "the page";
    }
    const KIND_OF = {
      h1: "heading",
      h2: "heading",
      h3: "heading",
      h4: "heading",
      h5: "heading",
      h6: "heading",
      p: "paragraph",
      a: "link",
      img: "image",
      picture: "image",
      svg: "graphic",
      li: "list item",
      ul: "list",
      ol: "list",
      td: "cell",
      th: "cell",
      tr: "row",
      input: "field",
      textarea: "field",
      select: "field",
      blockquote: "quote",
      figcaption: "caption",
      pre: "code",
      hr: "rule",
      body: "page"
    };
    const WORDY = /* @__PURE__ */ new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "a", "span", "label", "dt", "dd", "figcaption", "blockquote", "strong", "em", "small", "code", "b", "i"]);
    const PLACE_ID_MAX = 256;
    const PLACE_LABEL_MAX = 80;
    const tenth = (v) => Math.round(v * 10) / 10 || 0;
    const cutText = (text, max) => {
      const chars = Array.from(text.replace(/\s+/g, " ").trim());
      return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
    };
    function selectorFor(start) {
      const parts = [];
      let el = start;
      while (el && el.nodeType === 1 && el !== document.documentElement && parts.length < 12) {
        if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) {
          parts.unshift(`#${el.id}`);
          break;
        }
        const tag = el.tagName.toLowerCase();
        let i = 1;
        let same = 0;
        for (const sib of el.parentElement ? Array.from(el.parentElement.children) : []) {
          if (sib.tagName !== el.tagName) continue;
          same++;
          if (sib.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) i++;
        }
        parts.unshift(same > 1 ? `${tag}:nth-of-type(${i})` : tag);
        el = el.parentElement;
      }
      let out = parts.join(" > ");
      while (out.length > PLACE_ID_MAX && parts.length > 1) out = (parts.shift(), parts.join(" > "));
      return out.slice(0, PLACE_ID_MAX);
    }
    function shownRect(el) {
      const box = el.getBoundingClientRect();
      if (!WORDY.has(el.tagName.toLowerCase()) || !el.textContent?.trim()) return box;
      const range = document.createRange();
      range.selectNodeContents(el);
      const words = range.getBoundingClientRect();
      const left = Math.max(box.left, words.left);
      const top = Math.max(box.top, words.top);
      const right = Math.min(box.right, words.right);
      const bottom = Math.min(box.bottom, words.bottom);
      return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : box;
    }
    function pageFile() {
      const m = /^\/_f\/[^/]{1,128}\/(.*)$/.exec(location.pathname);
      if (!m) return void 0;
      let rest = m[1];
      try {
        rest = decodeURIComponent(rest);
      } catch {
      }
      return !rest || rest.endsWith("/") ? `${rest}index.html` : rest;
    }
    function placeOf(start) {
      try {
        let el = start;
        if (!el || el === document.documentElement) el = document.body;
        if (!el || !el.getBoundingClientRect) return void 0;
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute("role");
        const id = el.id && el.id.length <= PLACE_ID_MAX ? el.id : el === document.body ? "body" : selectorFor(el);
        const words = el.getAttribute("aria-label") || el.getAttribute("alt") || (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.getAttribute("placeholder") || el.name : "") || (el === document.body ? "" : el.textContent) || el.getAttribute("title") || "";
        const label = cutText(words, PLACE_LABEL_MAX);
        const r = shownRect(el);
        const sx = window.scrollX;
        const sy = window.scrollY;
        const at = {};
        const file = pageFile();
        if (file) at.file = file.slice(0, 200);
        const view = location.hash.slice(1);
        if (/^[A-Za-z0-9._~-]{1,128}$/.test(view) && !view.startsWith("comment-")) at.view = view;
        return {
          target: {
            id,
            kind: cutText(role || KIND_OF[tag] || tag, 32),
            ...label ? { label } : {},
            bounds: [tenth(r.left + sx), tenth(r.top + sy), tenth(r.width), tenth(r.height)]
          },
          space: { kind: "page", unit: "px", width: Math.round(document.documentElement.clientWidth || window.innerWidth), ...Object.keys(at).length ? { at } : {} }
        };
      } catch {
        return void 0;
      }
    }
    const finder = wordFinder(() => onPlaceMove());
    function anchorElement(anchor) {
      if (!isRecord(anchor) || typeof anchor.path !== "string") return null;
      return anchor.path ? finder.find(anchor.path, readMark(anchor.words)) : document.body;
    }
    const elementAt = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) ? document.elementFromPoint(p.x, p.y) : null;
    const placeOfAnchor = (anchor) => {
      const el = anchorElement(anchor);
      return el ? placeOf(el) : void 0;
    };
    const withPlace = (place) => place ? { place } : {};
    function viewportPoint(at) {
      if (!at) return null;
      if (typeof Element !== "undefined" && at instanceof Element) {
        const r = at.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return { x: (Number("x" in at ? at.x : 0) || 0) - window.scrollX, y: (Number("y" in at ? at.y : 0) || 0) - window.scrollY };
    }
    let placedDoc = null;
    let shellThreads = [];
    let fallbackDraft = null;
    let placeFrame = 0;
    let placeQueued = false;
    let placeObserver = null;
    function pinsShown() {
      if (anchors) return !!placedDoc && (commentsMode || anchors.callbacks.pinsOutsideMode === true && shellThreads.length > 0);
      return fallbackOn || !!fallbackDraft;
    }
    function shownAnchorElement(anchor) {
      if (!isRecord(anchor)) return null;
      const el = anchor.path ? anchorElement(anchor) : document.documentElement;
      if (!el) return null;
      if (isPageItself(el)) {
        const made = readScreen(anchor.screen);
        return made && isOtherScreen(made, screenNow()) ? null : el;
      }
      const dialog = Array.from(document.querySelectorAll("dialog:modal")).pop();
      return isSeen(el) && (!dialog || dialog.contains(el)) ? el : null;
    }
    function fallbackPoint(anchor) {
      const el = shownAnchorElement(anchor);
      if (!el || !isRecord(anchor)) return null;
      const r = anchorBounds(el);
      if (!r.width && !r.height) return null;
      const fx = typeof anchor.x === "number" && Number.isFinite(anchor.x) ? anchor.x : 0.5;
      const fy = typeof anchor.y === "number" && Number.isFinite(anchor.y) ? anchor.y : 0.5;
      return { x: r.left + r.width * fx, y: r.top + r.height * fy };
    }
    function sendPlaced() {
      placeQueued = false;
      placeFrame = 0;
      if (!pinsShown()) return;
      const map = {};
      if (anchors) {
        for (const k of Object.keys(placedDoc || {})) map[k] = placedDoc[k] ? viewportPoint(placedDoc[k]) : null;
      } else {
        for (const t of shellThreads) map[t.id] = fallbackPoint(t.anchor);
        if (fallbackDraft) map.composer = fallbackPoint(fallbackDraft);
        markOpenAnchor();
      }
      post({ __open_artifacts_comments_placed: true, map, registration: anchors?.registration });
    }
    function queuePlaced(frame = false) {
      if (frame) {
        if (!placeFrame) placeFrame = requestAnimationFrame(sendPlaced);
        return;
      }
      if (placeQueued) return;
      placeQueued = true;
      queueMicrotask(sendPlaced);
    }
    const onPlaceMove = () => {
      if (pinsShown()) queuePlaced(true);
    };
    window.addEventListener("scroll", onPlaceMove, { capture: true, passive: true });
    window.addEventListener("resize", onPlaceMove);
    function watchLayout(on) {
      if (on && !placeObserver && typeof MutationObserver === "function" && document.body) {
        placeObserver = new MutationObserver((changes) => {
          if (changes.some((change) => change.type !== "attributes")) finder.changed();
          onPlaceMove();
        });
        finder.changed();
        placeObserver.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        for (const type of MOVED) document.addEventListener(type, onPlaceMove);
      } else if (!on && placeObserver) {
        placeObserver.disconnect();
        placeObserver = null;
        for (const type of MOVED) document.removeEventListener(type, onPlaceMove);
        finder.stop();
      }
    }
    const MOVED = ["transitionrun", "transitionend", "animationend"];
    const sendListeners = /* @__PURE__ */ new Set();
    function commentResponseText(value, maxBytes) {
      if (typeof value !== "string" || value.length > maxBytes || !value.trim()) return void 0;
      return enc.encode(value).length <= maxBytes ? value : void 0;
    }
    async function answerCommentSend(ticket, payload) {
      let reply;
      for (const listener of [...sendListeners]) {
        if (!sendListeners.has(listener)) continue;
        try {
          const result = await listener(payload);
          if (result?.handled === true) {
            post({ __open_artifacts_comments_sent: true, ticket, handled: true, reply: commentResponseText(result.reply, 500) });
            return;
          }
          reply ??= commentResponseText(result?.reply, 500);
        } catch {
        }
      }
      post({ __open_artifacts_comments_sent: true, ticket, handled: false, reply });
    }
    let fallbackOn = false;
    let commentColor;
    let composing = false;
    function cursorRules() {
      let cursor = "crosshair";
      const rgb = typeof commentColor === "string" && commentColor.startsWith("#") ? commentColor.slice(1) : "";
      if (rgb.length === 6 && !/[^a-f0-9]/i.test(rgb)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><path d="M3 25V13a11 11 0 1 1 11 11H8Z" stroke="white" stroke-width="2" fill="#${rgb}"/></svg>`;
        cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 25, crosshair`;
      }
      return `*, *::before, *::after { cursor: ${cursor} !important; }
      ::highlight(${QUOTE_HIGHLIGHT}) { background-color: rgba(245, 158, 11, 0.35); }
      iframe, object, embed, ::part(artifact-frame) { pointer-events: none !important; }`;
    }
    let cursorStyle = null;
    let hoverBox = null;
    let hoverFrame = 0;
    let hoverTarget = null;
    function fallbackTarget(ev) {
      const target = ev.target;
      return target && target.nodeType === 1 ? target : target && target.parentElement || null;
    }
    function paintHover() {
      hoverFrame = 0;
      const el = hoverTarget;
      if (!el || el === document.documentElement || el === document.body || !el.getBoundingClientRect) {
        if (hoverBox) hoverBox.style.display = "none";
        return;
      }
      hoverBox ??= frameOnPage("solid");
      showFrame(hoverBox, el.getBoundingClientRect());
    }
    function frameOnPage(line) {
      const frame = document.createElement("div");
      frame.setAttribute("aria-hidden", "true");
      Object.assign(frame.style, {
        position: "fixed",
        zIndex: "2147483647",
        pointerEvents: "none",
        boxSizing: "border-box",
        border: `2px ${line} rgba(245, 158, 11, 0.8)`,
        borderRadius: "2px"
      });
      document.documentElement.append(frame);
      return frame;
    }
    function showFrame(frame, r) {
      Object.assign(frame.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    }
    let areaBox = null;
    let drawing = false;
    const QUOTE_HIGHLIGHT = "open-artifacts-comment";
    function showArea(box) {
      if (!box) return void (areaBox && (areaBox.style.display = "none"));
      if (!areaBox) {
        areaBox = frameOnPage("dashed");
        areaBox.setAttribute("data-comment-area", "");
        areaBox.style.background = "rgba(245, 158, 11, 0.12)";
      }
      showFrame(areaBox, box);
    }
    function markOpenAnchor() {
      const anchor = fallbackDraft ?? shellThreads.find((t) => t.active)?.anchor;
      const el = isRecord(anchor) && (anchor.area || anchor.quote) ? shownAnchorElement(anchor) : null;
      const { area: area2, quote } = isRecord(anchor) && el ? anchor : {};
      const shares = readShares(area2);
      if (!drawing) showArea(el && shares ? boxOfShares(shares, anchorBounds(el)) : null);
      if (typeof Highlight !== "function" || !CSS.highlights) return;
      const kept = readKept(quote);
      const words = el && kept ? findKept(kept, el) : null;
      if (words) CSS.highlights.set(QUOTE_HIGHLIGHT, new Highlight(words));
      else CSS.highlights.delete(QUOTE_HIGHLIGHT);
    }
    function fallbackMove(ev) {
      const target = fallbackTarget(ev);
      hoverTarget = target?.closest("[data-comment-pass]") ? null : target;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(paintHover);
    }
    function fallbackLeave() {
      hoverTarget = null;
      if (hoverBox) hoverBox.style.display = "none";
    }
    function compose(anchor, at, { place, ...what }) {
      fallbackLeave();
      call("comments", "compose", { anchor, at, click: true, ...what, ...withPlace(place) }).then((r) => {
        if (!fallbackOn && !composing) return;
        if (r.opened) {
          fallbackDraft = anchor;
          watchLayout(true);
        }
        queuePlaced();
      }).catch(() => {
      });
    }
    function composeAt(el, x, y) {
      if (el?.closest("[data-uncommentable]")) return;
      compose(anchorFor(el, { clientX: x, clientY: y }), { x, y }, { label: labelFor(el), place: placeOf(el) });
    }
    function composeArea(drawn, x, y) {
      if (drawn.width < SMALLEST_AREA || drawn.height < SMALLEST_AREA) return;
      const el = elementOfArea(drawn, anchorBounds) ?? document.body;
      const shares = sharesOf(drawn, el, anchorBounds);
      if (!shares) return;
      const at = anchorFor(el, { clientX: x, clientY: y });
      const held = heldChildren(el, drawn, anchorBounds);
      const anchor = { ...at, ...at.words && held.length ? { words: { tag: at.words.tag } } : {}, area: shares };
      const box = boxOfShares(shares, anchorBounds(el));
      const parts = held.length ? ` · ${held.length} element${held.length > 1 ? "s" : ""}` : "";
      const name = isPageItself(el) ? "the page" : labelFor(el);
      const words = areaInWords(el, box, anchorBounds);
      const place = placeOf(el);
      if (place?.target) place.target.bounds = [tenth(box.left + window.scrollX), tenth(box.top + window.scrollY), tenth(box.width), tenth(box.height)];
      compose(anchor, { x, y }, { label: `${name.slice(0, PLACE_LABEL_MAX - parts.length)}${parts}`, ...words ? { detail: `Marked area: ${words}` } : {}, area: true, place });
    }
    function composeQuote(range, x, y) {
      const quote = quoteOf(range);
      const root = range.commonAncestorContainer;
      const el = root.nodeType === 1 ? root : root.parentElement;
      if (!quote || !el || el.closest("[data-uncommentable]") || root.getRootNode() !== document) return false;
      const kept = keep(range, el);
      const place = placeAmong(range, el);
      const which = place ? `
(place ${place[0]} of ${place[1]} with these words in this element)` : "";
      compose({ ...anchorFor(el, { clientX: x, clientY: y }), ...kept ? { quote: kept } : {} }, { x, y }, { label: labelFor(el), detail: `Selected text: ${quote}${which}`, area: true, place: placeOf(el) });
      return true;
    }
    let keyedStop = null;
    function composeByKey(el, x, y) {
      keyedStop = el;
      composeAt(el, x, y);
    }
    const giveFocusBack = () => {
      const el = keyedStop;
      keyedStop = null;
      if (document.activeElement === document.body && (el instanceof HTMLElement || el instanceof SVGElement) && el.isConnected) el.focus({ preventScroll: true });
    };
    const temporaryTab = "+0";
    const commentStops = /* @__PURE__ */ new Set();
    const skipTab = [
      '[aria-hidden="true"]',
      "[inert]",
      "[hidden]",
      "[data-uncommentable]",
      "[data-comment-pass]",
      'button,input,select,textarea,summary,label,a[href],[contenteditable]:not([contenteditable="false" i])',
      ..."button link switch application checkbox radio radiogroup textbox searchbox combobox grid listbox menu menubar slider spinbutton tab tablist toolbar tree treegrid".split(" ").map((role) => `[role="${role}"]`)
    ].join(",");
    const blocks = "h1,h2,h3,h4,h5,h6,p,pre";
    function clearCommentStops() {
      for (const el of commentStops) {
        if (el.getAttribute("tabindex") === temporaryTab) el.removeAttribute("tabindex");
      }
      commentStops.clear();
    }
    function canTabTo(el) {
      if (el.hasAttribute("tabindex") || el.closest(skipTab) || el.parentElement?.closest(`${blocks},svg`)) return false;
      if (el.matches('img[alt=""]')) return false;
      if (el.matches("svg") && !el.matches('[role="img"],[aria-label],[aria-labelledby]') && !el.querySelector("title,text")) return false;
      const row = el.matches("tr") && !el.querySelector(`table,ul,ol,${blocks}`);
      if (!row && !el.matches(`img,svg,canvas,${blocks}`) && !Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) return false;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return false;
      if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      const style = getComputedStyle(el);
      return style.visibility === "visible" && style.opacity !== "0";
    }
    function tabThroughContent() {
      clearCommentStops();
      const scope = document.querySelector("dialog:modal") ?? document.body;
      if (!scope) return;
      const targets = scope.querySelectorAll(`${blocks},blockquote,article,section,div,span,li,figcaption,td,th,tr,canvas,img,svg`);
      const visible = Array.from(targets).filter(canTabTo);
      for (const el of visible) {
        el.setAttribute("tabindex", temporaryTab);
        commentStops.add(el);
      }
    }
    function commentKey(ev) {
      if (composing || ev.isComposing || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (ev.key === "Tab") return tabThroughContent();
      const el = document.activeElement;
      if (ev.key !== "Enter" || ev.shiftKey || !el || !commentStops.has(el) || el.getAttribute("tabindex") !== temporaryTab || el.closest(skipTab)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.repeat) return;
      if (!visibleMiddle(el)) el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      const box = el.getBoundingClientRect();
      const at = visibleMiddle(el) ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      composeByKey(el, at.x, at.y);
    }
    function commentFocus(ev) {
      const el = fallbackTarget(ev);
      if (!el || !commentStops.has(el)) return;
      if (ev.type === "focusout") return fallbackLeave();
      hoverTarget = el;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(paintHover);
    }
    let endPlacing = null;
    function placeByPointerAndKeys() {
      const keys = new AbortController();
      const endPointer = watchPointer({
        leaves: (el) => el.closest("[data-comment-pass]") !== null,
        press: (el, x, y, byKey) => {
          keyedStop = null;
          const box = el?.getBoundingClientRect();
          const outside = !!box && (x < box.left || x > box.right || y < box.top || y > box.bottom);
          const middle = byKey && outside && el ? visibleMiddle(el) : null;
          if (byKey && el) composeByKey(el, middle?.x ?? x, middle?.y ?? y);
          else composeAt((el && wordsOverScene(el)) ?? el, x, y);
        },
        drawing: (box) => {
          drawing = !!box;
          fallbackLeave();
          showArea(box);
        },
        drawn: composeArea,
        selected: composeQuote
      });
      enterOnOwnStops(() => fallbackOn && !composing, composeByKey, keys.signal);
      window.addEventListener("focus", giveFocusBack, { signal: keys.signal });
      window.addEventListener("pointerdown", () => keyedStop = null, { capture: true, signal: keys.signal });
      const locked = document.pointerLockElement;
      if (locked) document.exitPointerLock();
      return () => {
        endPointer();
        keys.abort();
        drawing = false;
        showArea(null);
        if (typeof Highlight === "function") CSS.highlights?.delete(QUOTE_HIGHLIGHT);
        if (locked?.isConnected && document.hasFocus()) void Promise.resolve(locked.requestPointerLock()).catch(() => {
        });
      };
    }
    function setFallback(on) {
      if (on === fallbackOn) {
        if (cursorStyle) cursorStyle.textContent = cursorRules();
        return;
      }
      fallbackOn = on;
      if (on) {
        endPlacing = placeByPointerAndKeys();
        document.addEventListener("mousemove", fallbackMove, true);
        document.addEventListener("mouseleave", fallbackLeave);
        document.addEventListener("scroll", fallbackLeave, true);
        window.addEventListener("keydown", commentKey, true);
        document.addEventListener("focusin", commentFocus);
        document.addEventListener("focusout", commentFocus);
        cursorStyle = document.createElement("style");
        cursorStyle.textContent = cursorRules();
        document.head.append(cursorStyle);
        watchLayout(true);
        queuePlaced();
      } else {
        endPlacing?.();
        endPlacing = null;
        document.removeEventListener("mousemove", fallbackMove, true);
        document.removeEventListener("mouseleave", fallbackLeave);
        document.removeEventListener("scroll", fallbackLeave, true);
        window.removeEventListener("keydown", commentKey, true);
        document.removeEventListener("focusin", commentFocus);
        document.removeEventListener("focusout", commentFocus);
        clearCommentStops();
        cursorStyle?.remove();
        cursorStyle = null;
        fallbackLeave();
        if (!composing) fallbackDraft = null;
        if (fallbackDraft) queuePlaced();
        else watchLayout(false);
      }
    }
    function onCommentsEvent(d) {
      const current = anchors;
      if (d.registration !== void 0 && current?.registration !== d.registration) return;
      const cb = current && current.callbacks;
      if (d.op === "mode") {
        commentsMode = !!d.on;
        commentColor = d.color;
        if (!commentsMode) {
          composing = false;
          current?.draftIds.clear();
        }
        if (cb && typeof cb.mode === "function") safely(() => cb.mode?.(commentsMode));
        else if (!anchors) setFallback(commentsMode);
        if (commentsMode) queuePlaced();
      } else if (d.op === "threads") {
        const rows = Array.isArray(d.threads) ? d.threads : [];
        shellThreads = [];
        for (const row of rows) {
          if (!isRecord(row) || typeof row.id !== "string" || !row.id || row.id.length > 256) continue;
          shellThreads.push({ id: row.id, anchor: row.anchor, resolved: row.resolved === true, active: row.active === true });
        }
        if (cb?.threads) safely(() => cb.threads?.(clone(shellThreads)));
        queuePlaced();
      } else if (d.op === "drafts" && current && cb?.drafts && Array.isArray(d.drafts)) {
        const next = [];
        current.draftIds.clear();
        for (const item of d.drafts) {
          if (!isRecord(item) || typeof item.id !== "string" || !item.id || typeof item.anchor !== "string") continue;
          current.draftIds.add(item.id);
          next.push({ id: item.id, anchor: item.anchor, open: item.open === true });
        }
        safely(() => cb.drafts?.(next));
      } else if (d.op === "posted" && cb?.posted && Array.isArray(d.ids)) {
        const saved = d.ids.filter((id) => typeof id === "string" && id.length > 0);
        if (saved.length) safely(() => cb.posted?.(saved));
      } else if (d.op === "reveal") {
        if (!current) return revealFallback(d.id);
        const id = d.id;
        if (!cb?.reveal || typeof id !== "string") return;
        const known = new Set(current.draftIds);
        for (const pin of shellThreads) known.add(pin.id);
        if (!known.has(id)) return;
        if (d.group !== true) return safely(() => cb.reveal?.(id));
        const ids = Array.isArray(d.ids) ? d.ids.filter((key) => typeof key === "string" && known.has(key)) : [];
        safely(() => cb.reveal?.(id, { group: true, ids: ids.length ? ids : [id], ...d.whole === true ? { whole: true } : {} }));
      } else if (d.op === "composing") {
        composing = d.state === true;
        if (composing) {
          clearCommentStops();
          fallbackLeave();
        } else if (d.state === false) {
          fallbackDraft = null;
          if (!current) markOpenAnchor();
          if (!fallbackOn) watchLayout(false);
        }
        const state = typeof d.state === "boolean" ? d.state : null;
        if (cb && typeof cb.composing === "function") safely(() => cb.composing?.(state));
      } else if (d.op === "words") {
        const words = current ? null : selectedWords();
        if (words && !composeQuote(words.range, words.x, words.y)) composeAt(words.el, words.x, words.y);
      } else if (d.op === "move") {
        void answerMove(cb, d);
      } else if (d.op === "send") {
        if (typeof d.ticket !== "string" || !isRecord(d.payload)) return;
        if (sendListeners.size) post({ __open_artifacts_comments_sent: true, ticket: d.ticket, pending: true });
        void answerCommentSend(d.ticket, d.payload);
      }
    }
    function revealFallback(id) {
      const t = shellThreads.find((x) => x.id === id);
      if (!t || !isRecord(t.anchor)) return;
      const { anchor } = t;
      const show = () => {
        if (anchor.path) anchorElement(anchor)?.scrollIntoView({ block: "center", inline: "nearest" });
        queuePlaced(true);
      };
      const el = anchor.path ? anchorElement(anchor) : null;
      if (!el || !turnToSlideOf(el, show)) show();
    }
    watchAlt({
      ready: () => commentsOffered && !anchors && !commentsMode,
      held: (on) => setFallback(!anchors && (on || commentsMode))
    });
    async function answerMove(cb, d) {
      const refuse = () => post({ __open_artifacts_comments_moved: true, n: d.n, refused: true });
      if (!cb || typeof cb.move !== "function" || typeof d.x !== "number" || !Number.isFinite(d.x) || typeof d.y !== "number" || !Number.isFinite(d.y)) return refuse();
      try {
        const answer = await Promise.race([
          Promise.resolve(cb.move(String(d.id), { x: d.x + window.scrollX, y: d.y + window.scrollY })),
          new Promise((resolve) => setTimeout(() => resolve(null), 2e3))
        ]);
        if (!answer || typeof answer !== "object" || typeof answer.anchor !== "string") return refuse();
        post({
          __open_artifacts_comments_moved: true,
          n: d.n,
          anchor: answer.anchor,
          ...withPlace(placeOf(elementAt({ x: d.x, y: d.y }))),
          ...typeof answer.label === "string" ? { label: answer.label } : {},
          ...typeof answer.detail === "string" ? { detail: answer.detail } : {}
        });
      } catch {
        refuse();
      }
    }
    const comments = {
      openComposer: (opts) => {
        const el = opts && opts.element || null;
        const r = el ? anchorBounds(el) : null;
        return call("comments", "compose", {
          anchor: el ? anchorFor(el) : { path: "", x: 0.5, y: 0.5 },
          at: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null,
          label: el ? labelFor(el) : "the page",
          ...withPlace(placeOf(el))
        });
      },
      anchorFor: (el) => anchorFor(el),
      create: (o) => call("comments", "create", { anchor: clone(o && o.anchor), text: o && o.text, label: o && o.label, ...withPlace(placeOfAnchor(o && o.anchor)) }).then((r) => ({ threadId: r.threadId, commentId: r.commentId })),
      reply: (a, b) => {
        const o = typeof a === "object" && a ? a : { threadId: a, text: b };
        return call("comments", "reply", { threadId: o.threadId, text: o.text }).then((r) => ({ threadId: r.threadId, commentId: r.commentId }));
      },
      resolve: (threadId, resolved) => call("comments", "resolve", { threadId, resolved: resolved !== false }).then(() => {
      }),
      delete: (threadId, commentId) => call("comments", "delete", { threadId, commentId }).then(() => {
      }),
      list: () => call("comments", "list", {}).then((r) => r.threads),
      sendToAgent: (o) => call("comments", "sendToAgent", { ...clone(o || {}), ...withPlace(o && !o.threadId ? placeOfAnchor(o.anchor) : void 0) }),
      canSendToAgent: () => call("comments", "canSendToAgent", {}),
      agentStatus: () => call("comments", "agentStatus", {}),
      onSendToAgent: (fn) => {
        sendListeners.add(fn);
        return () => sendListeners.delete(fn);
      },
      customAnchors: (callbacks) => {
        for (const prop of ["drafts", "posted"]) {
          if (callbacks?.[prop] !== void 0 && typeof callbacks[prop] !== "function") {
            return Promise.reject(new TypeError(`customAnchors: ${prop} must be a function.`));
          }
        }
        const mine = { callbacks: callbacks ?? {}, registration: ++anchorSerial, draftIds: /* @__PURE__ */ new Set() };
        const detach = () => {
          if (anchors !== mine) return;
          anchors = null;
          mine.draftIds.clear();
          placedDoc = null;
          setFallback(commentsMode);
        };
        anchors = mine;
        placedDoc = null;
        setFallback(false);
        const ctl = {
          // While registered, compose is the viewer's click (the shell turns comment mode on, or closes what is open).
          compose: (anchor, at, opts) => {
            if (anchors !== mine) return Promise.resolve({ opened: false });
            const o = opts || {};
            const point = viewportPoint(at);
            const el = typeof Element !== "undefined" && at instanceof Element ? at : elementAt(point);
            return call("comments", "compose", { anchor: clone(anchor), at: point, label: o.label, detail: o.detail, area: !!o.area, click: true, ...withPlace(el ? placeOf(el) : void 0) });
          },
          open: (id, at) => anchors === mine ? call("comments", "open", { id, at: viewportPoint(at), registration: mine.registration }) : Promise.resolve({ opened: false }),
          // Kept in document points: reported now, and again on every scroll and resize.
          placed: (map) => {
            if (anchors !== mine) return;
            const doc = {};
            for (const k of Object.keys(map || {})) {
              const v = map[k];
              doc[k] = v && typeof v === "object" ? typeof Element !== "undefined" && v instanceof Element ? v : { x: Number("x" in v ? v.x : void 0), y: Number("y" in v ? v.y : void 0) } : null;
            }
            placedDoc = doc;
            queuePlaced();
          },
          domAnchor: (el, ev) => anchorFor(el, ev),
          exitMode: () => {
            if (anchors === mine) void call("comments", "mode", { on: false }).catch(() => {
            });
          },
          release: () => {
            if (anchors !== mine) return;
            detach();
            void call("comments", "custom", { on: false, registration: mine.registration }).catch(() => {
            });
          },
          areas: void 0
        };
        return call("comments", "custom", {
          on: true,
          registration: mine.registration,
          pins: callbacks?.pinsOutsideMode === true,
          move: typeof callbacks?.move === "function",
          drafts: typeof callbacks?.drafts === "function",
          posted: typeof callbacks?.posted === "function"
        }).then(() => ctl, (error) => {
          detach();
          throw error;
        });
      }
    };
    let sampleModule = null;
    let sampleLoading = null;
    const sampleHost = {
      framed,
      config: () => configs.sample || {},
      budget: () => timeoutOf("sample", "sample")[0],
      id: () => {
        crypto.getRandomValues(salt);
        return `a${salt[0].toString(36)}.${++seq}`;
      },
      send: (id, method, args, activation) => {
        if (!framed) return false;
        const msg = { __frame_cap: true, cap: "sample", id, method, args };
        if (brokerGen !== void 0) msg.brokerGen = brokerGen;
        try {
          if (activation) parentWin.postMessage(msg, { targetOrigin: SHELL, includeUserActivation: true });
          else parentWin.postMessage(msg, SHELL);
          return true;
        } catch {
          return false;
        }
      },
      route: (id, handler) => {
        if (handler) sampleRoutes.set(id, handler);
        else sampleRoutes.delete(id);
      }
    };
    function loadSample() {
      if (sampleModule) return Promise.resolve(sampleModule);
      if (sampleLoading) return sampleLoading;
      sampleLoading = new Promise((resolve) => {
        const slot = "__openArtifactsSample";
        let over = false;
        const done = () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          Reflect.deleteProperty(window, slot);
          if (!sampleModule) sampleLoading = null;
          resolve(sampleModule);
        };
        const timer = setTimeout(done, SAMPLE_LOAD_MS);
        Object.defineProperty(window, slot, {
          configurable: true,
          value: (factory) => {
            if (!sampleModule) sampleModule = factory(sampleHost);
            done();
          }
        });
        const script = document.createElement("script");
        script.src = SAMPLE_SRC;
        script.async = true;
        script.addEventListener("load", done);
        script.addEventListener("error", done);
        (document.head || document.documentElement).appendChild(script);
      });
      return sampleLoading;
    }
    const sampleMissing = () => Promise.reject({ code: "upstream_error", message: "The page side of sample did not load." });
    const abortedSignal = (options) => {
      try {
        return isRecord(options) && typeof AbortSignal !== "undefined" && options.signal instanceof AbortSignal && options.signal.aborted;
      } catch {
        return false;
      }
    };
    let sampleEarly = 0;
    const sampleCall = (json) => (input, options) => {
      const aborted = abortedSignal(options);
      if (sampleModule) return sampleModule.call(input, options, json, aborted);
      if (sampleEarly >= SAMPLE_MAX_EARLY) {
        return Promise.reject({ code: "queue_overflow", message: `At most ${SAMPLE_MAX_EARLY} sample calls may wait while the page side of sample loads.` });
      }
      sampleEarly++;
      return loadSample().then(
        (m) => {
          sampleEarly--;
          return m ? m.call(input, options, json, aborted) : sampleMissing();
        },
        (error) => {
          sampleEarly--;
          throw error;
        }
      );
    };
    const sample = Object.freeze(
      Object.assign(sampleCall(false), {
        json: sampleCall(true),
        limits: () => sampleModule ? sampleModule.limits() : loadSample().then((m) => m ? m.limits() : sampleMissing())
      })
    );
    let mcpModule = null;
    let mcpLoading = null;
    const mcpHost = {
      framed,
      config: () => configs.mcp || {},
      id: () => {
        crypto.getRandomValues(salt);
        return `c${salt[0].toString(36)}.${++seq}`;
      },
      send: (id, method, args) => {
        if (!framed) return false;
        const msg = { __frame_cap: true, cap: "mcp", id, method, args };
        if (brokerGen !== void 0) msg.brokerGen = brokerGen;
        try {
          parentWin.postMessage(msg, SHELL);
          return true;
        } catch {
          return false;
        }
      },
      // The shell's answers about a call come back by its id, as sample's do.
      route: (id, handler) => sampleHost.route(id, handler)
    };
    function loadMcp() {
      if (mcpModule) return Promise.resolve(mcpModule);
      if (mcpLoading) return mcpLoading;
      mcpLoading = new Promise((resolve) => {
        const slot = "__openArtifactsMcp";
        let over = false;
        const done = () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          Reflect.deleteProperty(window, slot);
          if (!mcpModule) mcpLoading = null;
          resolve(mcpModule);
        };
        const timer = setTimeout(done, SAMPLE_LOAD_MS);
        Object.defineProperty(window, slot, {
          configurable: true,
          value: (factory) => {
            if (!mcpModule) mcpModule = factory(mcpHost);
            done();
          }
        });
        const script = document.createElement("script");
        script.src = MCP_SRC;
        script.async = true;
        script.addEventListener("load", done);
        script.addEventListener("error", done);
        (document.head || document.documentElement).appendChild(script);
      });
      return mcpLoading;
    }
    const mcpMissing = () => frameError("upstream_error", "The page side of mcp did not load.", { retryable: true }, "McpError");
    const viaMcp = (name) => (...args) => mcpModule ? mcpModule[name](...args) : loadMcp().then((m) => m ? m[name](...args) : Promise.reject(mcpMissing()));
    const mcpPermission = (server) => call("mcp", "state", {}).then(
      (state) => {
        const v = isRecord(state) && isRecord(state.servers) ? state.servers[server] : void 0;
        return v === "granted" || v === "denied" || v === "prompt" ? v : "unavailable";
      },
      () => "unavailable"
    );
    const mcp = Object.freeze({
      callTool: viaMcp("callTool"),
      listTools: viaMcp("listTools"),
      describeTool: viaMcp("describeTool"),
      invalidate: (...args) => {
        if (mcpModule) return mcpModule.invalidate(...args);
        void loadMcp().then((m) => m && m.invalidate(...args));
      },
      watchTool: (...args) => {
        if (mcpModule) return mcpModule.watchTool(...args);
        let stop = null;
        let off = false;
        void loadMcp().then((m) => {
          if (off) return;
          if (m) stop = m.watchTool(...args);
          else if (typeof args[3] === "function") args[3]({ type: "error", error: mcpMissing() });
        });
        return () => {
          off = true;
          stop?.();
        };
      },
      server: (name) => {
        if (typeof name !== "string" || !name) throw frameError("bad_request", "mcp.server(name): the connector's name, as declared.", null, "McpError");
        return new Proxy(Object.freeze({}), {
          get: (_t, tool) => {
            if (typeof tool !== "string" || tool === "then" || tool === "toJSON") return void 0;
            return (input, options) => mcp.callTool(name, tool, input, options).then((r) => isRecord(r) ? r.payload : r);
          }
        });
      }
    });
    const EMBED_INPUT_MAX = 262144;
    const EMBED_EMIT_MAX = 65536;
    const EMBED_SIZE_MAX = 1e5;
    const EMBED_MAX = 12;
    const EMBED_HELLO_MS = 3e4;
    const EMBED_NEAR = "400px";
    const EMBED_SCHEME_MS = 400;
    const EMBED_FOCUS_MS = 250;
    const EMBED_MIN_LAYOUT = 200;
    const EMBED_LINGER_MS = 5e3;
    const EMBED_SIZES = "open-artifacts:embed-sizes";
    const EMBED_HEIGHT = 480;
    const EMBED_HEIGHT_MIN = 40;
    const EMBED_HEIGHT_MAX = 2e4;
    const AROUND_WINDOW_MAX = 100;
    const EMBED_FILL = "max(320px, 80vh)";
    const EMBED_KEY = /^[A-Za-z0-9_-]{8,64}$/;
    const EMBED_RECT_MAX = 1e6;
    const EMBED_KINDS = {
      page: "Page",
      data: "Dashboard",
      docs: "Doc",
      sheets: "Sheet",
      slides: "Deck",
      design: "Design",
      "design-system": "Design system",
      whiteboard: "Board",
      motion: "Film"
    };
    const EMBED_NOTICES = {
      not_found: "The artifact to show here was not found.",
      self: "A page cannot show itself here.",
      nested: "A page shown inside another cannot show an artifact itself.",
      element: "This element cannot hold an artifact.",
      bad_call: "The artifact to show here was not named correctly.",
      timeout: "The artifact did not start in time.",
      unsupported: "This kind of embed does not run here.",
      needs_allow: "This page may not use the connector whose app shows here."
    };
    const EMBED_APP_REFUSED = ["not_granted", "consent_required", "approval_required"];
    const EMBED_APP_INPUT_MS = 300;
    const EMBED_NOTICE = "The artifact cannot be shown here.";
    const EMBED_CSS = `
.box, .notice {
  --bg: #ffffff; --fg: #1f2328; --muted: #656d76; --line: rgba(31, 35, 40, 0.14); --hover: rgba(31, 35, 40, 0.06); --ring: #0969da;
  color-scheme: light; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.box[data-scheme="dark"], .notice[data-scheme="dark"] {
  --bg: #1b1b1f; --fg: #e6e6e9; --muted: #9a9aa3; --line: rgba(255, 255, 255, 0.14); --hover: rgba(255, 255, 255, 0.08); --ring: #4c9aff;
  color-scheme: dark;
}
.box {
  display: flex; flex-direction: column; height: 100%; box-sizing: border-box; overflow: hidden;
  border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--fg);
}
iframe { display: block; flex: 1 1 auto; min-height: 0; width: 100%; border: 0; background: transparent; }
.foot {
  flex: none; display: flex; align-items: center; gap: 8px; height: 44px; box-sizing: border-box;
  padding: 0 8px 0 14px; border-top: 1px solid var(--line); white-space: nowrap;
}
.kind { flex: none; color: var(--muted); }
.title { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.open {
  flex: none; margin-left: auto; height: 28px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px;
  background: transparent; color: inherit; font: inherit; font-weight: 500; cursor: pointer;
}
.open:hover { background: var(--hover); }
.open:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.notice { margin: 0 0 8px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.missing { display: flex; align-items: center; gap: 8px; white-space: normal; }
.link { color: inherit; }
.box[data-waiting] { border-color: transparent; background: transparent; }
.box[data-away="true"] { position: absolute; visibility: hidden; left: -10000px; width: 640px; }
.box[data-overlay] { border-color: transparent; background: transparent; min-width: 160px; min-height: 120px; }
.spacer { display: block; flex: 1 1 auto; min-height: 0; width: 100%; }
.foot-space { flex: none; height: 44px; }
`;
    const embedFail = (message) => frameError("invalid_argument", message, null, "EmbedError");
    function hear(what, fn, ...args) {
      try {
        fn(...args);
      } catch (e) {
        console.error(`openArtifacts.embed ${what} listener threw:`, e);
      }
    }
    function jsonText(value, max) {
      let text;
      try {
        text = JSON.stringify(value);
      } catch {
        return null;
      }
      if (typeof text !== "string" || text.length > max) return null;
      return text.length * 3 <= max || enc.encode(text).length <= max ? text : null;
    }
    let embedded = false;
    let embedHost = null;
    const inputListeners = /* @__PURE__ */ new Set();
    let embedInput = null;
    let embedInputGen = 0;
    function setInput(value) {
      const text = jsonText(value === void 0 ? null : value, Infinity);
      const next = text === null ? null : JSON.parse(text);
      if (sameData(embedInput, next)) return;
      embedInput = next;
      embedInputGen++;
      for (const fn of [...inputListeners]) if (inputListeners.has(fn)) hear("onInput", fn, clone(next));
      followHeight();
    }
    function startEmbedded(input, host) {
      embedded = true;
      embedHost = typeof host === "string" ? host : null;
      setInput(input);
      followHeight();
    }
    function onEmbedInput(input) {
      if (embedded) setInput(input);
    }
    let fitting = null;
    let sizeFrame = 0;
    let sizeObserver;
    let sizing = false;
    let fitHeight = null;
    let measureCard = false;
    let sizeOnLoad = false;
    let sizeSent;
    let aroundWindow = 0;
    let outgrown = 0;
    let grewAlong = 0;
    let followsWindow = false;
    function followHeight() {
      const on = fitting !== false && (measureCard || embedded && (embedInput === null || fitting === true));
      if (on === sizing) return;
      sizing = on;
      if (on) {
        if (typeof ResizeObserver === "function") {
          sizeObserver ||= new ResizeObserver(queueHeight);
          sizeObserver.observe(document.documentElement);
          window.addEventListener("resize", onSized);
        }
        document.addEventListener("open-artifacts:part", queueHeight);
        if (document.readyState === "complete") queueHeight();
        else if (!sizeOnLoad) {
          sizeOnLoad = true;
          window.addEventListener("load", queueHeight, { once: true });
        }
        return;
      }
      sizeObserver?.disconnect();
      window.removeEventListener("resize", onSized);
      document.removeEventListener("open-artifacts:part", queueHeight);
      if (typeof sizeSent === "number" || sizeSent === "fills") {
        sizeSent = null;
        post({ __frame_embed_size: true, height: null });
      }
    }
    function queueHeight() {
      if (sizing && !sizeFrame) sizeFrame = requestAnimationFrame(sendHeight);
    }
    function hasPartOfWindow() {
      return [document.body, ...document.body.children].some((part) => {
        const { height, minHeight } = getComputedStyle(part);
        return [height, minHeight].some((value) => Math.abs(parseFloat(value) - innerHeight) <= 1);
      });
    }
    function leaveOut(more) {
      if (more === aroundWindow) return;
      aroundWindow = more;
      document.documentElement.style.scrollbarWidth = more ? "none" : "";
    }
    function onSized() {
      if (!sizing || fitHeight !== null || typeof sizeSent !== "number" || Math.abs(innerHeight - sizeSent) > 1) return;
      const more = document.documentElement.getBoundingClientRect().height - innerHeight;
      if (more <= 1 || !hasPartOfWindow()) return void (outgrown = 0);
      if (more <= AROUND_WINDOW_MAX) leaveOut(more);
      else if (++outgrown === 2) {
        followsWindow = true;
        queueHeight();
      }
    }
    function sendHeight() {
      sizeFrame = 0;
      if (!sizing) return;
      if (embedded && document.documentElement.clientWidth < EMBED_MIN_LAYOUT) return;
      let measured = fitHeight ?? contentHeight();
      if (!Number.isFinite(measured)) return;
      if (fitHeight === null) {
        if (Math.abs(measured - innerHeight - aroundWindow) > 1) leaveOut(0);
        followsWindow ||= growsAlong(Math.ceil(measured));
        if (followsWindow) {
          if (sizeSent === "fills") return;
          sizeSent = "fills";
          return post({ __frame_embed_size: true, height: null, ...embedded ? { fills: true } : {} });
        }
        measured -= aroundWindow;
      }
      measured = Math.ceil(measured);
      const height = Math.min(EMBED_SIZE_MAX, Math.max(0, measured));
      if (typeof sizeSent === "number" && Math.abs(height - sizeSent) < 1) return;
      sizeSent = height;
      post({ __frame_embed_size: true, height });
    }
    function contentHeight() {
      const root = document.documentElement.getBoundingClientRect();
      let { height } = root;
      for (const part of document.querySelectorAll("[data-shown-part]")) height = Math.max(height, part.getBoundingClientRect().bottom - root.top);
      return height;
    }
    let measuredIn = 0;
    let measuredLast = 0;
    function growsAlong(measured) {
      const by = innerHeight - measuredIn;
      if (measuredIn && by && aroundWindow === 0 && measured - measuredLast === by) grewAlong++;
      measuredIn = innerHeight;
      measuredLast = measured;
      return embedded && grewAlong > 1;
    }
    const embedRoots = /* @__PURE__ */ new WeakMap();
    const pageEmbeds = /* @__PURE__ */ new Map();
    const embedSlots = /* @__PURE__ */ new Set();
    const embedFrames = /* @__PURE__ */ new Set();
    let embedListening = false;
    const overlayEmbeds = /* @__PURE__ */ new Map();
    let placing = 0;
    const isPlain = (value) => isRecord(value) && !Array.isArray(value);
    function embedCallOf(raw) {
      if (!isPlain(raw)) return "bad_call";
      let slug = raw.slug;
      let input = raw.input;
      let app = null;
      if (raw.tool !== void 0 && raw.tool !== null && raw.tool !== "render_artifact") {
        const { server, tool } = raw;
        if (typeof server !== "string" || !server || typeof tool !== "string" || !tool) return "unsupported";
        if (input !== void 0 && !isPlain(input)) return "bad_call";
        app = { server, tool };
        slug = `app ${server} ${tool}`;
      } else if (raw.tool === "render_artifact") {
        if (!isPlain(raw.input)) return "bad_call";
        slug = raw.input.slug;
        input = raw.input.input;
      }
      if (typeof slug !== "string") return "bad_call";
      const link = slug.trim();
      if (!link || link.length > 4096) return "bad_call";
      if (raw.editable !== void 0 && typeof raw.editable !== "boolean") return "bad_call";
      const inputText = jsonText(input === void 0 ? null : input, EMBED_INPUT_MAX);
      if (inputText === null) return "bad_call";
      return {
        link,
        app,
        editable: raw.editable !== false,
        theme: raw.theme === "light" || raw.theme === "dark" ? raw.theme : null,
        input: JSON.parse(inputText),
        inputText
      };
    }
    function embedTargetOf(answer) {
      if (!isPlain(answer) || typeof answer.url !== "string") return null;
      let url;
      try {
        url = new URL(answer.url);
      } catch {
        return null;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") return null;
      let open = `${url.origin}${url.pathname}${url.hash}`;
      try {
        if (typeof answer.open === "string" && /^https?:$/.test(new URL(answer.open).protocol)) open = answer.open;
      } catch {
      }
      return {
        type: typeof answer.type === "string" ? answer.type : "",
        title: typeof answer.title === "string" ? answer.title.trim() : "",
        url: url.href,
        origin: url.origin,
        open
      };
    }
    const overlayKeyOf = (answer) => isPlain(answer) && typeof answer.overlay === "string" && EMBED_KEY.test(answer.overlay) ? answer.overlay : null;
    const kindOf = (type) => Object.hasOwn(EMBED_KINDS, type) ? EMBED_KINDS[type] : "Artifact";
    function colourOf(text) {
      if (typeof text !== "string") return null;
      const t = text.trim().toLowerCase();
      if (t === "transparent") return [0, 0, 0, 0];
      const m = /^([a-z]+)\((.*)\)$/.exec(t);
      if (!m) return null;
      let fn = m[1];
      let body = m[2];
      if (fn === "color") {
        const srgb = /^srgb\s+(.*)$/.exec(body);
        if (!srgb) return null;
        fn = "srgb";
        body = srgb[1];
      }
      const [main = "", alpha] = body.split("/");
      const parts = main.split(/[\s,]+/).filter(Boolean);
      const amount = (part, scale) => !part ? NaN : part.endsWith("%") ? parseFloat(part) / 100 : parseFloat(part) / scale;
      const a = alpha !== void 0 ? amount(alpha.trim(), 1) : parts.length === 4 ? amount(parts[3], 1) : 1;
      let rgb;
      if (fn === "rgb" || fn === "rgba") rgb = parts.slice(0, 3).map((p) => amount(p, 255));
      else if (fn === "srgb") rgb = parts.slice(0, 3).map((p) => amount(p, 1));
      else if (fn === "oklch" || fn === "oklab" || fn === "lab" || fn === "lch") {
        const l = amount(parts[0], fn.startsWith("ok") ? 1 : 100);
        rgb = [l, l, l];
      } else return null;
      if (rgb.length !== 3 || !rgb.every(Number.isFinite) || !Number.isFinite(a)) return null;
      return [...rgb, a].map((v) => Math.min(1, Math.max(0, v)));
    }
    function schemeBehind(start) {
      const viewer = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      const layers = [];
      try {
        for (let node = start; node; node = node.parentElement) {
          const c = colourOf(getComputedStyle(node).backgroundColor);
          if (!c || c[3] <= 0) continue;
          layers.push(c);
          if (c[3] >= 1) break;
        }
      } catch {
      }
      if (!layers.length) return viewer;
      let [r, g, b] = layers[layers.length - 1][3] >= 1 ? layers.pop() : viewer === "dark" ? [0.07, 0.07, 0.07] : [1, 1, 1];
      for (let i = layers.length - 1; i >= 0; i--) {
        const [lr, lg, lb, la] = layers[i];
        r = lr * la + r * (1 - la);
        g = lg * la + g * (1 - la);
        b = lb * la + b * (1 - la);
      }
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5 ? "dark" : "light";
    }
    const schemeOf = (e) => e.call?.theme ?? (e.el ? schemeBehind(e.el) : "light");
    function embedNode(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== void 0) node.textContent = text;
      return node;
    }
    const stateOf = (e) => Object.freeze({ status: e.status, ...e.reason === void 0 ? {} : { reason: e.reason }, ...e.cause === void 0 ? {} : { cause: e.cause } });
    function setStatus(e, status, reason, cause) {
      if (e.status === status && e.reason === reason && e.cause === cause) return;
      e.status = status;
      e.reason = reason;
      e.cause = cause;
      const state = stateOf(e);
      for (const fn of [...e.statusFns]) if (e.statusFns.has(fn)) hear("onStatus", fn, state);
    }
    function showChildren(e, notice, link) {
      if (!e.root) return;
      const nodes = notice !== void 0 || link ? [embedNode("style", void 0, EMBED_CSS)] : [];
      if (notice !== void 0) {
        const line = embedNode("div", "notice", notice);
        line.setAttribute("data-scheme", e.scheme);
        nodes.push(line);
      }
      nodes.push(document.createElement("slot"));
      if (link) nodes.push(link);
      e.root.replaceChildren(...nodes);
    }
    const hasNoWords = (e) => !e.el?.firstElementChild && !e.el?.textContent?.trim();
    function linkToArtifact(e) {
      const href = e.target?.open ?? e.call?.link ?? "";
      if (!hasNoWords(e) || !/^https?:\/\//i.test(href)) return null;
      const link = embedNode("a", "link", `Open ${e.el?.getAttribute("title") || e.target?.title || "artifact"}`);
      link.setAttribute("href", href);
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noreferrer");
      link.addEventListener("click", (ev) => {
        ev.preventDefault();
        openInTab(href);
      });
      return link;
    }
    const openInTab = (url) => void post({ __frame_nav: true, url, rawHref: url, newTab: true }, true);
    const heightOf = (e) => {
      if (e.fills) return EMBED_FILL;
      return `${e.height === null ? EMBED_HEIGHT : Math.min(EMBED_HEIGHT_MAX, Math.max(EMBED_HEIGHT_MIN, e.height))}px`;
    };
    let lastSizes = null;
    function sizesKnown() {
      if (lastSizes) return lastSizes;
      lastSizes = {};
      try {
        const kept = JSON.parse(sessionStorage.getItem(EMBED_SIZES) ?? "{}");
        if (isPlain(kept)) {
          for (const [link, size] of Object.entries(kept)) {
            if (isPlain(size) && (size.height === null || Number.isFinite(size.height))) lastSizes[link] = { height: size.height, fills: size.fills === true };
          }
        }
      } catch {
      }
      return lastSizes;
    }
    function resize(e, size) {
      e.height = size.height;
      e.fills = size.fills;
      const sized = e.frame ?? e.spacer;
      if (sized) sized.style.height = heightOf(e);
      if (e.shown) {
        sizesKnown()[e.shown.link] = size;
        try {
          sessionStorage.setItem(EMBED_SIZES, JSON.stringify(lastSizes));
        } catch {
        }
      }
      e.el?.dispatchEvent(new Event("load"));
    }
    function drawFrame(e, target) {
      const kind = kindOf(target.type);
      const frame = embedNode("iframe");
      frame.setAttribute("title", target.title || kind);
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("src", target.url);
      drawBox(e, frame, embedNode("span", "kind", kind), embedNode("span", "title", target.title), openButton(e));
    }
    function drawApp(e, server, html) {
      const frame = embedNode("iframe");
      frame.setAttribute("title", e.el?.getAttribute("title") || server);
      frame.setAttribute("sandbox", "allow-scripts allow-forms");
      frame.setAttribute("srcdoc", html);
      drawBox(e, frame, embedNode("span", "kind", "App"), embedNode("span", "title", server));
      return frame;
    }
    function drawBox(e, frame, ...footer) {
      const box = embedNode("div", "box");
      box.setAttribute("data-scheme", e.scheme);
      frame.setAttribute("part", "artifact-frame");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.style.height = heightOf(e);
      const foot = embedNode("div", "foot");
      foot.append(...footer);
      box.append(frame, foot);
      e.root.replaceChildren(embedNode("style", void 0, EMBED_CSS), box);
      e.box = box;
      e.frame = frame;
      embedFrames.add(e);
      if (!embedListening) {
        embedListening = true;
        window.addEventListener("message", onEmbedMessage);
        focusTimer = setInterval(noteFocus, EMBED_FOCUS_MS);
      }
    }
    function drawPlaceholder(e, key) {
      const box = embedNode("div", "box");
      box.setAttribute("data-overlay", "");
      box.setAttribute("data-scheme", e.scheme);
      const spacer = embedNode("div", "spacer");
      spacer.style.height = heightOf(e);
      box.append(spacer, embedNode("div", "foot-space"));
      e.root.replaceChildren(embedNode("style", void 0, EMBED_CSS), box);
      e.box = box;
      e.spacer = spacer;
      e.key = key;
      overlayEmbeds.set(key, e);
      showOverlay(e);
      if (!placing) placing = requestAnimationFrame(placeOverlays);
    }
    const toInner = (message) => post(message);
    function showOverlay(e) {
      if (!e.key || !e.shown) return;
      const text = `${e.scheme}
${e.shown.inputText}`;
      if (text === e.sentShow) return;
      e.sentShow = text;
      toInner({ __frame_embed_show: true, key: e.key, scheme: e.scheme, input: e.shown.input });
    }
    function dropOverlay(e) {
      if (!e.key) return;
      stopHelloWait(e);
      if (overlayEmbeds.get(e.key) === e) overlayEmbeds.delete(e.key);
      toInner({ __frame_embed_drop: true, key: e.key });
      e.key = null;
      e.sentShow = "";
      e.sentPlace = "";
    }
    const quarter = (v) => Math.max(-EMBED_RECT_MAX, Math.min(EMBED_RECT_MAX, Math.round(v * 4) / 4));
    function flatParent(node) {
      if (node.assignedSlot) return node.assignedSlot;
      if (node.parentElement) return node.parentElement;
      const root = node.parentNode;
      return root && root.host ? root.host : null;
    }
    function boxesOwnOverflow(node) {
      if (node === document.documentElement) return false;
      return node !== document.body || getComputedStyle(document.documentElement).overflow !== "visible";
    }
    function viewportSize() {
      const root = document.documentElement;
      return document.compatMode === "CSS1Compat" && root ? [root.clientWidth, root.clientHeight] : [innerWidth, innerHeight];
    }
    function shownPart(box, r) {
      if (typeof box.checkVisibility === "function" && !box.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
      let left = r.left;
      let top = r.top;
      let right = r.right;
      let bottom = r.bottom;
      for (let node = flatParent(box); node && node !== document.documentElement; node = flatParent(node)) {
        const style = getComputedStyle(node);
        const clipsX = style.overflowX !== "visible";
        const clipsY = style.overflowY !== "visible";
        if ((clipsX || clipsY) && boxesOwnOverflow(node)) {
          const at = node.getBoundingClientRect();
          const x = at.left + node.clientLeft;
          const y = at.top + node.clientTop;
          if (clipsX) {
            left = Math.max(left, x);
            right = Math.min(right, x + node.clientWidth);
          }
          if (clipsY) {
            top = Math.max(top, y);
            bottom = Math.min(bottom, y + node.clientHeight);
          }
        }
        if (style.position === "fixed") break;
      }
      const [width, height] = viewportSize();
      left = Math.max(left, 0);
      top = Math.max(top, 0);
      right = Math.min(right, width);
      bottom = Math.min(bottom, height);
      if (right - left <= 0 || bottom - top <= 0) return null;
      return { x: quarter(left), y: quarter(top), width: quarter(right - left), height: quarter(bottom - top) };
    }
    function placeOverlays() {
      placing = 0;
      if (!overlayEmbeds.size) return;
      for (const e of overlayEmbeds.values()) {
        if (!e.box || !e.key) continue;
        const r = e.box.getBoundingClientRect();
        const rect = { x: quarter(r.left), y: quarter(r.top), width: quarter(r.width), height: quarter(r.height) };
        const clip = shownPart(e.box, r);
        const inert = commentsMode;
        const text = JSON.stringify([rect, clip, inert]);
        if (text === e.sentPlace) continue;
        e.sentPlace = text;
        toInner({ __frame_embed_place: true, key: e.key, rect, clip, inert });
      }
      placing = requestAnimationFrame(placeOverlays);
    }
    const scrollsOn = (overflow, size, client, at, d) => d !== 0 && /^(auto|scroll|overlay)$/.test(overflow) && size > client && (d > 0 ? at + client < size - 0.5 : at > 0);
    function scrollFor(e, dx, dy) {
      let target = null;
      for (let node = e.el; node && node !== document.documentElement; node = flatParent(node)) {
        if (!boxesOwnOverflow(node)) continue;
        const style = getComputedStyle(node);
        if (scrollsOn(style.overflowY, node.scrollHeight, node.clientHeight, node.scrollTop, dy) || scrollsOn(style.overflowX, node.scrollWidth, node.clientWidth, node.scrollLeft, dx)) {
          target = node;
          break;
        }
      }
      target ??= document.scrollingElement;
      const by = { left: dx, top: dy, behavior: "instant" };
      if (target && typeof target.scrollBy === "function") target.scrollBy(by);
      else window.scrollBy(by);
    }
    function onOverlayEvent(d) {
      const e = typeof d.key === "string" ? overlayEmbeds.get(d.key) : void 0;
      if (!e) return;
      if (d.event === "hello") {
        stopHelloWait(e);
        showPart(e, true);
        setStatus(e, "live");
      } else if (d.event === "part") {
        if (typeof d.found === "boolean") showPart(e, d.found);
      } else if (d.event === "size") {
        if (d.height !== null && (typeof d.height !== "number" || !Number.isFinite(d.height))) return;
        resize(e, { height: d.height, fills: d.fills === true });
      } else if (d.event === "emit") {
        const text = jsonText(d.data, Infinity);
        if (text === null) return;
        for (const fn of [...e.messageFns]) if (e.messageFns.has(fn)) hear("onMessage", fn, JSON.parse(text));
      } else if (d.event === "refused") {
        settle(e, "blocked", typeof d.reason === "string" && d.reason ? d.reason : "upstream_error");
      } else if (d.event === "scroll") {
        if (typeof d.dx === "number" && typeof d.dy === "number" && Number.isFinite(d.dx) && Number.isFinite(d.dy)) scrollFor(e, d.dx, d.dy);
      }
    }
    function stopHelloWait(e) {
      if (e.timer) clearTimeout(e.timer);
      e.timer = null;
      e.watch?.disconnect();
      e.watch = null;
    }
    function awaitHello(e) {
      stopHelloWait(e);
      const gen = e.gen;
      const start = () => {
        e.timer = setTimeout(() => {
          e.timer = null;
          if (e.gen === gen && e.status === "loading") settle(e, "blocked", "timeout");
        }, EMBED_HELLO_MS);
      };
      const watched = e.frame ?? e.box;
      if (typeof IntersectionObserver !== "function" || !watched) return start();
      const watch = new IntersectionObserver((entries) => {
        if (e.watch !== watch || !entries.some((entry) => entry.isIntersecting)) return;
        watch.disconnect();
        e.watch = null;
        start();
      });
      e.watch = watch;
      watch.observe(watched);
    }
    function dropFrame(e) {
      stopHelloWait(e);
      e.app?.close();
      e.app = null;
      if (e.used && e.frame) linger(e.frame);
      e.used = false;
      e.frame = null;
      e.box = null;
      e.spacer = null;
      e.missing = null;
      embedFrames.delete(e);
      if (!embedFrames.size && embedListening) {
        embedListening = false;
        window.removeEventListener("message", onEmbedMessage);
        clearInterval(focusTimer);
      }
    }
    let focusTimer;
    function noteFocus() {
      for (const e of embedFrames) if (e.frame && e.root?.activeElement === e.frame && !e.el?.closest("[inert]")) e.used = true;
    }
    function takeFocusFrom(frame) {
      const root = frame.getRootNode();
      if (!(root instanceof ShadowRoot) || root.activeElement !== frame) return frame.isConnected;
      frame.blur();
      return frame.isConnected && root.activeElement !== frame;
    }
    function linger(frame) {
      if (!frame.isConnected) return;
      const { offsetWidth, offsetHeight } = frame;
      const aside = embedNode("div");
      const root = aside.attachShadow({ mode: "closed" });
      if (!root.moveBefore || !takeFocusFrom(frame)) return;
      aside.inert = true;
      aside.style.cssText = `all: initial; position: fixed; inset: 0 auto auto 0; width: ${offsetWidth}px; height: ${offsetHeight}px; opacity: 0; pointer-events: none;`;
      document.documentElement.append(aside);
      root.moveBefore(frame, null);
      const until = Date.now() + EMBED_LINGER_MS;
      const timer = setInterval(() => {
        if (Date.now() < until && root.activeElement !== frame && root.fullscreenElement === null) return;
        clearInterval(timer);
        aside.remove();
      }, 100);
    }
    let nearWatch = null;
    function watchNear(e, el) {
      if (typeof IntersectionObserver !== "function") {
        e.near = true;
        return;
      }
      const options = { root: document, rootMargin: EMBED_NEAR, scrollMargin: EMBED_NEAR };
      nearWatch ??= new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          const seen = pageEmbeds.get(target);
          if (!seen) continue;
          seen.near = isIntersecting;
          if (embedSlots.delete(seen)) embedSlots.add(seen);
        }
        tendEmbeds();
      }, options);
      nearWatch.observe(el);
    }
    const embedsAway = () => [...embedSlots].filter((e) => !e.near);
    function tendEmbeds() {
      for (const e of pageEmbeds.values()) if (e.waiting && e.near) void applyEmbed(e, e.asked);
      for (const e of embedsAway().slice(0, -EMBED_MAX)) wait(e);
    }
    function wait(e) {
      e.gen++;
      dropFrame(e);
      dropOverlay(e);
      embedSlots.delete(e);
      const box = embedNode("div", "box");
      box.setAttribute("data-waiting", "");
      const space = embedNode("div", "spacer");
      space.style.height = heightOf(e);
      const link = linkToArtifact(e);
      space.append(document.createElement("slot"), ...link ? [link] : []);
      box.append(space, embedNode("div", "foot-space"));
      e.root.replaceChildren(embedNode("style", void 0, EMBED_CSS), box);
      e.target = null;
      e.shown = null;
      e.box = box;
      e.waiting = true;
      setStatus(e, "fallback", "over_cap");
    }
    let lookChangedAt = 0;
    let lookPending = false;
    function followLook() {
      const wait2 = lookChangedAt + EMBED_SCHEME_MS - Date.now();
      lookPending = wait2 > 0;
      if (lookPending) return void setTimeout(followLook, wait2);
      for (const e of pageEmbeds.values()) if (e.shown && !e.shown.theme) takeScheme(e);
    }
    function watchLook() {
      const changed = () => {
        lookChangedAt = Date.now();
        if (!lookPending) followLook();
      };
      matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", changed);
      if (typeof MutationObserver !== "function") return;
      const attributes = new MutationObserver(changed);
      attributes.observe(document.documentElement, { attributes: true });
      attributes.observe(document.body, { attributes: true });
    }
    let watchingPage = false;
    function followPage() {
      if (watchingPage) return;
      watchingPage = true;
      watchLook();
      window.addEventListener("blur", () => setTimeout(noteFocus));
      window.addEventListener("pointerdown", noteFocus, true);
      window.addEventListener("online", () => {
        for (const e of pageEmbeds.values()) {
          if (e.status === "blocked" && (e.reason === "timeout" || e.reason === "upstream_error")) void applyEmbed(e, e.asked);
        }
      });
      document.addEventListener("securitypolicyviolation", (ev) => {
        if (ev.disposition !== "enforce" || ev.effectiveDirective !== "frame-src") return;
        for (const e of embedFrames) {
          if (e.status === "loading" && e.target && isAddressOf(ev.blockedURI, e.target.origin)) settle(e, "fallback", "unsupported", "csp");
        }
      });
    }
    function isAddressOf(blocked, origin) {
      if (`${blocked}:` === new URL(origin).protocol) return true;
      try {
        return new URL(blocked).origin === origin;
      } catch {
        return false;
      }
    }
    function takeScheme(e) {
      const scheme = schemeOf(e);
      if (scheme === e.scheme) return;
      e.scheme = scheme;
      e.box?.setAttribute("data-scheme", scheme);
      e.missing?.line.setAttribute("data-scheme", scheme);
      if ((e.status === "live" || e.missing) && e.target) sayHello(e);
      e.app?.schemeChanged();
      showOverlay(e);
    }
    function showPart(e, found) {
      if (!e.root || !e.box || found === !e.missing) return;
      if (found) {
        e.missing.line.remove();
        e.missing.slot.remove();
        e.missing = null;
        e.box.setAttribute("data-away", "false");
        setStatus(e, "live");
        return;
      }
      const line = embedNode("div", "notice missing", "This part can’t be found.");
      line.setAttribute("data-scheme", e.scheme);
      line.append(openButton(e));
      e.missing = { line, slot: document.createElement("slot") };
      e.box.setAttribute("data-away", "true");
      e.root.append(line, e.missing.slot);
      setStatus(e, "blocked", "part_missing");
    }
    function openButton(e) {
      const name = e.target?.title || (e.target ? kindOf(e.target.type) : "the artifact");
      const open = embedNode("button", "open", "Open");
      open.setAttribute("type", "button");
      open.setAttribute("aria-label", `Open ${name} in a new tab`);
      open.addEventListener("click", () => {
        if (e.key) return void post({ __frame_embed_open: true, key: e.key }, true);
        if (e.target) post({ __frame_nav: true, url: e.target.open, rawHref: e.target.open, newTab: true }, true);
      });
      return open;
    }
    function settle(e, status, reason, cause) {
      dropFrame(e);
      dropOverlay(e);
      embedSlots.delete(e);
      e.waiting = false;
      e.scheme = schemeOf(e);
      const notice = Object.hasOwn(EMBED_NOTICES, reason) ? EMBED_NOTICES[reason] : EMBED_NOTICE;
      const missingApp = e.call?.app && status === "fallback" && hasNoWords(e) ? `${e.el?.getAttribute("title") || e.call.app.server} can’t be shown here.` : void 0;
      showChildren(e, status === "blocked" ? notice : missingApp, status === "fallback" || reason === "timeout" ? linkToArtifact(e) : null);
      e.target = null;
      e.shown = null;
      setStatus(e, status, reason, cause);
    }
    function toEmbed(e, message) {
      const win = e.frame?.contentWindow;
      if (!win || !e.target) return;
      try {
        win.postMessage({ ...message, openArtifact: message.openArtifacts }, e.target.origin);
      } catch {
      }
    }
    const sayHello = (e) => toEmbed(e, { openArtifacts: "host_hello", protocol: 1, caps: {}, theme: { scheme: e.scheme } });
    const sendInput = (e) => toEmbed(e, { openArtifacts: "embed_input", input: e.shown ? e.shown.input : null });
    function onEmbedMessage(ev) {
      if (!ev.source) return;
      for (const e of embedFrames) {
        if (!e.frame || !e.target || ev.source !== e.frame.contentWindow) continue;
        if (ev.origin !== e.target.origin) return;
        const d = ev.data;
        if (!isRecord(d)) return;
        const kind = typeof d.openArtifacts === "string" ? d.openArtifacts : d.openArtifact;
        if (kind === "shell_hello") {
          stopHelloWait(e);
          sayHello(e);
          sendInput(e);
          showPart(e, true);
          setStatus(e, "live");
        } else if (kind === "embed_part") {
          if (typeof d.found === "boolean") showPart(e, d.found);
        } else if (kind === "embed_size") {
          if (d.height !== null && (typeof d.height !== "number" || !Number.isFinite(d.height))) return;
          resize(e, { height: d.height, fills: d.fills === true });
        } else if (kind === "embed_emit") {
          const text = jsonText(d.data, Infinity);
          if (text === null) return;
          for (const fn of [...e.messageFns]) if (e.messageFns.has(fn)) hear("onMessage", fn, JSON.parse(text));
        }
        return;
      }
    }
    async function applyEmbed(e, asked) {
      if (e.removed || !e.root) return;
      const gen = ++e.gen;
      e.asked = asked;
      e.waiting = false;
      let raw = asked;
      if (typeof asked === "function") {
        try {
          raw = await asked();
        } catch (error) {
          console.error("openArtifacts.embed: the function that gives the call threw:", error);
          raw = null;
        }
        if (gen !== e.gen) return;
      }
      const next = embedCallOf(raw);
      if (typeof next === "string") {
        e.call = null;
        return settle(e, "blocked", next);
      }
      const shown = e.shown;
      e.call = next;
      if (e.app && shown?.link === next.link) {
        const same = shown.inputText === next.inputText;
        if (same) e.shown = next;
        takeScheme(e);
        if (same) return;
        await new Promise((done) => setTimeout(done, EMBED_APP_INPUT_MS));
        return gen === e.gen ? startApp(e, next, gen) : void 0;
      }
      if ((e.target || e.key) && shown && shown.link === next.link && shown.editable === next.editable) {
        e.shown = next;
        takeScheme(e);
        if (e.key) showOverlay(e);
        else if (shown.inputText !== next.inputText && (e.status === "live" || e.missing)) sendInput(e);
        return;
      }
      await whenInit();
      if (gen !== e.gen) return;
      if (embedded) return settle(e, "blocked", "nested");
      if (shown?.link !== next.link) {
        const { height, fills } = sizesKnown()[next.link] ?? { height: null, fills: false };
        e.height = height;
        e.fills = fills;
      }
      if (!embedSlots.has(e)) {
        if (!e.near && embedsAway().length >= EMBED_MAX) return wait(e);
        embedSlots.add(e);
      }
      dropOverlay(e);
      if (next.app) return startApp(e, next, gen);
      if (!e.box) e.root.replaceChildren();
      let answer;
      try {
        answer = await call("embed", "resolve", { link: next.link, editable: next.editable }, "EmbedError");
      } catch (error) {
        if (gen !== e.gen) return;
        const code = isRecord(error) && typeof error.code === "string" && error.code ? error.code : "upstream_error";
        if (code === "unsupported" || code === "snapshot") return settle(e, "fallback", code);
        if (code === "too_many") {
          const away = embedsAway().find((other) => other.key);
          if (!e.near || !away) return wait(e);
          wait(away);
          return applyEmbed(e, asked);
        }
        return settle(e, "blocked", code === "invalid_argument" ? "bad_call" : code);
      }
      const key = overlayKeyOf(answer);
      if (gen !== e.gen) {
        if (key) toInner({ __frame_embed_drop: true, key });
        return;
      }
      const target = key ? null : embedTargetOf(answer);
      if (!key && !target) return settle(e, "blocked", "upstream_error");
      dropFrame(e);
      e.target = target;
      e.shown = next;
      e.scheme = schemeOf(e);
      if (key) drawPlaceholder(e, key);
      else drawFrame(e, target);
      setStatus(e, "loading");
      awaitHello(e);
    }
    async function startApp(e, call2, gen) {
      if (!call2.app) return;
      const { server, tool } = call2.app;
      const module = (await whenInit())?.grants.has("mcp") ? await loadMcp() : null;
      if (gen !== e.gen) return;
      if (!module) return settle(e, "fallback", "unsupported");
      dropFrame(e);
      e.root?.replaceChildren();
      e.target = null;
      e.shown = call2;
      e.scheme = schemeOf(e);
      setStatus(e, "loading");
      e.app = module.app(server, tool, call2.input, {
        draw: (html) => drawApp(e, server, html),
        scheme: () => e.scheme,
        live: () => setStatus(e, "live"),
        height: (px) => resize(e, { height: px, fills: false }),
        open: openInTab,
        failed: (error) => {
          const code = isRecord(error) && typeof error.code === "string" ? error.code : "";
          console.warn(`openArtifacts.embed: ${tool} of ${server}:`, error);
          if (EMBED_APP_REFUSED.includes(code)) settle(e, "blocked", "needs_allow");
          else settle(e, "fallback", code.startsWith("capability_") ? "unsupported" : "failed");
        }
      });
    }
    function removeEmbed(e, reason = "removed") {
      if (e.removed) return;
      e.removed = true;
      e.gen++;
      dropFrame(e);
      dropOverlay(e);
      embedSlots.delete(e);
      e.waiting = false;
      e.target = null;
      e.shown = null;
      if (reason === "removed") e.statusFns.clear();
      e.messageFns.clear();
      if (e.el && pageEmbeds.get(e.el) === e) {
        pageEmbeds.delete(e.el);
        nearWatch?.unobserve(e.el);
      }
      const held = e.el ? embedRoots.get(e.el) : void 0;
      if (held && held.embed === e) {
        held.embed = null;
        held.root.replaceChildren(document.createElement("slot"));
      }
      setStatus(e, "fallback", reason);
      e.statusFns.clear();
      tendEmbeds();
    }
    function listenTo(set, fn, name) {
      if (typeof fn !== "function") throw embedFail(`${name}(listener) takes a function.`);
      set.add(fn);
      return () => void set.delete(fn);
    }
    function viewOf2(e) {
      return Object.freeze({
        get status() {
          return e.status;
        },
        get reason() {
          return e.reason;
        },
        get cause() {
          return e.cause;
        },
        update: (next) => applyEmbed(e, next),
        remove: () => removeEmbed(e),
        onStatus(fn) {
          const stop = listenTo(e.statusFns, fn, "onStatus");
          if (e.removed) stop();
          hear("onStatus", fn, stateOf(e));
          return stop;
        },
        onMessage: (fn) => listenTo(e.messageFns, fn, "onMessage")
      });
    }
    async function renderEmbed(el, raw) {
      const e = {
        el: null,
        root: null,
        status: "loading",
        reason: void 0,
        cause: void 0,
        gen: 0,
        removed: false,
        asked: null,
        call: null,
        shown: null,
        target: null,
        app: null,
        frame: null,
        box: null,
        key: null,
        spacer: null,
        sentShow: "",
        sentPlace: "",
        scheme: "light",
        height: null,
        fills: false,
        near: false,
        waiting: false,
        used: false,
        missing: null,
        timer: null,
        watch: null,
        statusFns: /* @__PURE__ */ new Set(),
        messageFns: /* @__PURE__ */ new Set()
      };
      const view = viewOf2(e);
      if (typeof Element !== "function" || !(el instanceof Element)) {
        setStatus(e, "blocked", "element");
        return view;
      }
      e.el = el;
      let held = embedRoots.get(el);
      if (held?.embed) removeEmbed(held.embed, "replaced");
      if (!held) {
        try {
          held = { root: el.attachShadow({ mode: "closed" }), embed: null };
        } catch {
          setStatus(e, "blocked", "element");
          return view;
        }
        embedRoots.set(el, held);
      }
      held.embed = e;
      e.root = held.root;
      pageEmbeds.set(el, e);
      followPage();
      watchNear(e, el);
      await applyEmbed(e, raw);
      return view;
    }
    const embed = {
      render: renderEmbed,
      get embedded() {
        return embedded;
      },
      host: () => embedHost === null ? null : { id: embedHost },
      input: () => clone(embedInput),
      onInput(fn) {
        if (typeof fn !== "function") throw embedFail("onInput(listener) takes a function.");
        const listener = fn;
        if (!inputListeners.has(listener)) {
          inputListeners.add(listener);
          if (embedInput !== null) {
            const at = embedInputGen;
            queueMicrotask(() => {
              if (inputListeners.has(listener) && at === embedInputGen) hear("onInput", listener, clone(embedInput));
            });
          }
        }
        return () => void inputListeners.delete(listener);
      },
      fit(to) {
        const height = typeof to === "number" && Number.isFinite(to) && to > 0 ? to : null;
        if (typeof to !== "boolean" && height === null) throw embedFail("fit(to) takes true, false or a height in px.");
        fitting = to !== false;
        fitHeight = height;
        followHeight();
        queueHeight();
      },
      emit(data) {
        const text = jsonText(data, EMBED_EMIT_MAX);
        if (text === null) throw embedFail(`emit(data) takes JSON of at most ${EMBED_EMIT_MAX} bytes.`);
        if (!embedded) return false;
        post({ __frame_embed_emit: true, data: JSON.parse(text) });
        return true;
      }
    };
    function mcpStub() {
      const fail = (method) => () => call("mcp", method, {}, "McpError");
      const callTool = fail("callTool");
      return Object.freeze({
        callTool,
        listTools: fail("listTools"),
        describeTool: fail("describeTool"),
        invalidate: () => void 0,
        watchTool: (...args) => {
          const handler = args[3];
          if (typeof handler !== "function") throw frameError("bad_request", "watchTool(server, tool, input, handler, options?): handler is a function.", null, "McpError");
          let off = false;
          callTool().catch((error) => {
            if (off) return;
            try {
              handler({ type: "error", error });
            } catch (e) {
              console.error("openArtifacts.mcp.watchTool handler threw:", e);
            }
          });
          return () => {
            off = true;
          };
        },
        server: (name) => {
          if (typeof name !== "string" || !name) throw frameError("bad_request", "mcp.server(name): the connector's name, as declared.", null, "McpError");
          return new Proxy(Object.freeze({}), {
            get: (_t, tool) => typeof tool !== "string" || tool === "then" || tool === "toJSON" ? void 0 : callTool
          });
        }
      });
    }
    function stub(name) {
      if (name === "mcp") return mcpStub();
      return new Proxy(
        name === "sample" ? () => {
        } : {},
        {
          apply: () => call(name, "call", {}),
          get: (_t, prop) => {
            if (typeof prop === "symbol" || prop === "then" || prop === "toJSON") return void 0;
            if (prop === "available") return true;
            return () => call(name, String(prop), {});
          }
        }
      );
    }
    const mediaFailure = (e) => {
      if (e instanceof Error && typeof e.code === "string") throw e;
      const r = isRecord(e) ? e : {};
      throw frameError(r.code, r.message ?? String(e), typeof r.fix === "string" ? { fix: r.fix } : void 0, "MediaError");
    };
    function mediaCall(kind, request, options) {
      if (!isRecord(request) || Array.isArray(request)) return Promise.reject(frameError("invalid_request", `media.${kind}: the request is an object.`, null, "MediaError"));
      const o = isRecord(options) ? options : {};
      const signal = typeof AbortSignal !== "undefined" && o.signal instanceof AbortSignal ? o.signal : void 0;
      const onProgress = typeof o.onProgress === "function" ? o.onProgress : void 0;
      if (signal?.aborted) return Promise.reject(frameError("cancelled", "The call was cancelled before it was sent.", null, "MediaError"));
      const { kind: _kind, ...rest } = request;
      let id = "";
      const onAbort = () => {
        if (id) call("media", "cancel", { call: id }).catch(() => {
        });
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const progress = onProgress ? (p) => {
        if (isRecord(p) && typeof p.done === "number") onProgress({ done: p.done, ...typeof p.total === "number" ? { total: p.total } : {}, ...typeof p.note === "string" ? { note: p.note } : {} });
      } : void 0;
      return call("media", "call", { request: { ...rest, kind } }, "MediaError", void 0, { onId: (given) => id = given, ...progress ? { onProgress: progress } : {} }).catch(mediaFailure).finally(() => signal?.removeEventListener("abort", onAbort));
    }
    const media = {
      limits: () => call("media", "limits", {}, "MediaError").catch(mediaFailure),
      speech: (request, options) => mediaCall("speech", request, options),
      transcript: (request, options) => mediaCall("transcript", request, options),
      image: (request, options) => mediaCall("image", request, options),
      music: (request, options) => mediaCall("music", request, options),
      sfx: (request, options) => mediaCall("sfx", request, options),
      video: (request, options) => mediaCall("video", request, options),
      provenance: (ref) => call("media", "provenance", { ref: String(ref ?? "") }, "MediaError").then(
        (out) => isRecord(out) && isRecord(out.provenance) ? out.provenance : null,
        mediaFailure
      )
    };
    const ARTIFACTS_WATCH_MS = 3e3;
    const ARTIFACTS_WATCH_MIN_MS = 1e3;
    const artifacts = {
      info: (link) => call("artifacts", "info", { link: typeof link === "string" ? link : "" }, "ArtifactsError"),
      open: (link) => call("artifacts", "open", { link: typeof link === "string" ? link : "" }, "ArtifactsError"),
      watch(link, handler, options) {
        if (typeof handler !== "function") throw frameError("invalid_argument", "watch(link, handler, options?): handler is a function.", null, "ArtifactsError");
        const listener = handler;
        const asked = isRecord(options) ? Number(options.every) : NaN;
        const every = Math.max(ARTIFACTS_WATCH_MIN_MS, Number.isFinite(asked) ? asked : ARTIFACTS_WATCH_MS);
        const onError = isRecord(options) && typeof options.onError === "function" ? options.onError : null;
        let stopped = false;
        let last = null;
        let failing = null;
        let timer;
        let looking = false;
        const look = async () => {
          timer = void 0;
          if (stopped || looking) return;
          if (document.visibilityState !== "hidden") {
            looking = true;
            try {
              const info = await artifacts.info(link);
              const seen = JSON.stringify(info);
              if (!stopped && (seen !== last || failing !== null)) {
                last = seen;
                failing = null;
                try {
                  listener(info);
                } catch (e) {
                  console.error("openArtifacts.artifacts watch handler threw:", e);
                }
              }
            } catch (error) {
              const code = isRecord(error) && typeof error.code === "string" ? error.code : "upstream_error";
              if (!stopped && onError && code !== failing) {
                failing = code;
                try {
                  onError(error);
                } catch (e) {
                  console.error("openArtifacts.artifacts watch onError threw:", e);
                }
              }
            }
            looking = false;
          }
          if (!stopped) timer = setTimeout(() => void look(), every);
        };
        const back = () => {
          if (stopped || document.visibilityState === "hidden") return;
          clearTimeout(timer);
          void look();
        };
        document.addEventListener("visibilitychange", back);
        void look();
        return () => {
          stopped = true;
          clearTimeout(timer);
          document.removeEventListener("visibilitychange", back);
        };
      }
    };
    const namespaces = { db, artifact: self, assets, downloads, user, permissions, room, comments, network, embed, media, artifacts };
    const mounted = /* @__PURE__ */ Object.create(null);
    function namespaceOf(key) {
      if (stubs.indexOf(key) >= 0) return mounted[key] ||= stub(key);
      if (key === "sample") return sample;
      if (key === "mcp") return mcp;
      if (!Object.hasOwn(namespaces, key)) return null;
      if (!mounted[key]) {
        const ns = /* @__PURE__ */ Object.create(null);
        const src = namespaces[key];
        for (const k of Object.keys(src)) Object.defineProperty(ns, k, Object.getOwnPropertyDescriptor(src, k));
        delete ns.then;
        mounted[key] = Object.freeze(ns);
      }
      return mounted[key];
    }
    let pageVer = (/^\/_f\/([^/]{1,128})\//.exec(location.pathname) || [])[1] || "0";
    const HOT_MAX_BYTES = 262144;
    const HOT_FRESH_MS = 1e4;
    const HOT_NOTE = /^[a-z0-9._:-]{1,64}$/;
    const HOT_HANDOFFS = ["ok", "empty", "snapshot_error", "snapshot_timeout", "unclonable", "oversize", "unavailable"];
    const VERSIONED_PATH = /^\/_f\/([^/]{1,128})\//;
    const nestedFrame = (() => {
      try {
        return window.frameElement !== null;
      } catch {
        return true;
      }
    })();
    const hotStore = (() => {
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    })();
    const hotKey = (() => {
      try {
        const tab = JSON.parse(window.name)?.tab;
        if (typeof tab === "string" && /^[0-9a-z]{1,32}$/.test(tab)) return `open-artifacts:hot:${tab}`;
      } catch {
      }
      return "open-artifacts:hot";
    })();
    const hotPath = (/^\/_f\/[^/]{1,128}\/(.*)$/.exec(location.pathname)?.[1] ?? location.pathname).replace(/(^|\/)index\.html$/, "$1");
    const hotNote = (value) => typeof value === "string" && HOT_NOTE.test(value) ? value : void 0;
    function isHotRecord(value) {
      return isRecord(value) && typeof value.at === "number" && typeof value.path === "string" && typeof value.gen === "number" && typeof value.ver === "string" && HOT_HANDOFFS.includes(value.handoff) && (value.data === void 0 || typeof value.data === "string");
    }
    function takeHandover() {
      if (!framed || nestedFrame || !hotStore) return null;
      let raw = null;
      try {
        raw = hotStore.getItem(hotKey);
        hotStore.removeItem(hotKey);
      } catch {
        return null;
      }
      if (raw === null) return null;
      try {
        const value = JSON.parse(raw);
        return isHotRecord(value) && value.path === hotPath && Date.now() - value.at <= HOT_FRESH_MS ? value : null;
      } catch {
        return null;
      }
    }
    const handover = takeHandover();
    let hotData = {};
    let hotFrom = null;
    if (handover) {
      let handoff = handover.handoff;
      if (handoff === "ok" && handover.data !== void 0) {
        try {
          hotData = JSON.parse(handover.data);
        } catch {
          handoff = "unclonable";
        }
      }
      hotFrom = Object.freeze({ ver: handover.ver, handoff, ...handover.note ? { note: handover.note } : {} });
    }
    const hotGen = handover ? handover.gen : 0;
    let hotAbort = null;
    let hotLeaving = false;
    function hotSignal() {
      if (!hotAbort) {
        hotAbort = new AbortController();
        if (hotLeaving) hotAbort.abort();
      }
      return hotAbort.signal;
    }
    let snapshotTaker = null;
    let updateHandler = null;
    let startHandler = null;
    let leavingNote;
    function hotDemand() {
      post({ __frame_hot_demand: true, snapshot: snapshotTaker !== null, accept: updateHandler !== null });
    }
    function storeHandover(gen, handoff, data) {
      if (!hotStore) return "unavailable";
      const record = { at: Date.now(), path: hotPath, gen, ver: pageVer, handoff, ...leavingNote ? { note: leavingNote } : {}, ...data !== void 0 ? { data } : {} };
      try {
        hotStore.setItem(hotKey, JSON.stringify(record));
        return handoff;
      } catch {
        return "unavailable";
      }
    }
    function onHotCapture(d) {
      if (nestedFrame) return;
      const capture = typeof d.gen === "number" ? d.gen : 0;
      const timeoutMs = typeof d.timeoutMs === "number" && d.timeoutMs >= 0 ? Math.min(d.timeoutMs, 6e4) : 1e3;
      try {
        hotLeaving = true;
        hotAbort?.abort();
      } catch {
      }
      let done = false;
      const finish = (handoff, data) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        post({ __frame_hot_snapshot: true, gen: capture, handoff: storeHandover(hotGen + 1, handoff, data) });
      };
      const take = snapshotTaker;
      const timer = setTimeout(() => finish("snapshot_timeout"), timeoutMs);
      if (!take) return finish("empty");
      Promise.resolve().then(() => take(Object.freeze({ timeoutMs }))).then(
        (value) => {
          let text;
          try {
            text = JSON.stringify(value);
          } catch {
            return finish("unclonable");
          }
          if (typeof text !== "string") return finish("unclonable");
          if (new TextEncoder().encode(text).length > HOT_MAX_BYTES) return finish("oversize");
          finish("ok", text);
        },
        () => finish("snapshot_error")
      );
    }
    function adoptVersion(ver) {
      const m = VERSIONED_PATH.exec(location.pathname);
      if (!m) return;
      try {
        history.replaceState(history.state, "", `/_f/${encodeURIComponent(ver)}/${location.pathname.slice(m[0].length)}${location.search}${location.hash}`);
      } catch {
      }
      pageVer = ver;
    }
    function onHotUpdate(d) {
      const id = d.id;
      if (typeof id !== "number") return;
      const fromVer = isRecord(d.from) && typeof d.from.ver === "string" ? d.from.ver : pageVer;
      const toVer = isRecord(d.to) && typeof d.to.ver === "string" ? d.to.ver : "";
      const changed = Array.isArray(d.changed) ? Object.freeze(d.changed.filter((p) => typeof p === "string")) : null;
      const timeoutMs = typeof d.timeoutMs === "number" && d.timeoutMs >= 0 ? Math.min(d.timeoutMs, 6e4) : 1500;
      const handle = updateHandler;
      if (!handle || !toVer) return post({ __frame_hot_verdict: true, id, verdict: "restart" });
      let verdict = null;
      let note;
      let hard = false;
      let answered = false;
      const decide = (choice) => {
        if (answered || verdict !== null) return false;
        verdict = choice;
        return true;
      };
      const update = Object.freeze({
        from: Object.freeze({ ver: fromVer }),
        to: Object.freeze({ ver: toVer }),
        changed,
        adopt() {
          if (decide("applied")) adoptVersion(toVer);
        },
        defer() {
          decide("deferred");
        },
        restart(options) {
          if (!decide("restart")) return;
          note = hotNote(options?.note);
          hard = options?.required === "hard-reload";
        }
      });
      const answer = () => {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        const chosen = verdict ?? "restart";
        if (chosen === "restart" && note) leavingNote = note;
        post({ __frame_hot_verdict: true, id, verdict: chosen, ...chosen === "restart" && hard ? { required: "hard-reload" } : {} });
      };
      const timer = setTimeout(answer, timeoutMs);
      Promise.resolve().then(() => handle(update)).then(answer, (error) => {
        if (verdict === "applied") adoptVersion(fromVer);
        verdict = "restart";
        note ??= "accept_error";
        answer();
        setTimeout(() => {
          throw error;
        });
      });
    }
    const hot = Object.freeze({
      get data() {
        return hotData;
      },
      get from() {
        return hotFrom;
      },
      get gen() {
        return hotGen;
      },
      get signal() {
        return hotSignal();
      },
      snapshot(take) {
        if (typeof take !== "function") return;
        const first = snapshotTaker === null;
        snapshotTaker = take;
        if (first) hotDemand();
      },
      ready(start) {
        if (typeof start !== "function" || startHandler !== null) return;
        startHandler = start;
        queueMicrotask(() => {
          const result = start(hotData);
          if (!result || typeof result.then !== "function") return;
          post({ __frame_reveal_hold: true });
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            post({ __frame_reveal_ready: true });
          };
          setTimeout(release, 5e3);
          Promise.resolve(result).then(release, release);
        });
      },
      accept(handle) {
        if (typeof handle !== "function") return;
        const first = updateHandler === null;
        updateHandler = handle;
        if (first) hotDemand();
      },
      restart(options) {
        const note = hotNote(options?.note);
        if (note) leavingNote = note;
        post({ __frame_hot_restart: true, ...options?.required === "hard-reload" ? { required: "hard-reload" } : {} });
      }
    });
    function want(cap) {
      return new Promise((resolve) => {
        const done = (value) => {
          clearTimeout(timer);
          wants.delete(cap);
          resolve(value);
        };
        const timer = setTimeout(() => done(null), WANT_TIMEOUT_MS);
        wants.set(cap, (g) => {
          if (typeof g.brokerGen === "number") brokerGen = g.brokerGen;
          if (!isRecord(g.grant) || cap === "network") return done(null);
          configs[cap] = isRecord(g.grant.config) ? g.grant.config : {};
          done(namespaceOf(cap));
        });
        post({ __frame_cap_want: true, cap: cap === "artifact" ? "self" : cap, ver: pageVer });
      });
    }
    const slots = /* @__PURE__ */ new Map();
    const KNOWN = /^[a-z][a-z0-9]{0,23}$/;
    function use(name) {
      if (typeof name !== "string") return Promise.resolve(null);
      if (name === "hot") return Promise.resolve(hot);
      const key = name === "self" ? "artifact" : name;
      if (!KNOWN.test(key) || !Object.hasOwn(namespaces, key) && key !== "sample" && key !== "mcp" && stubs.indexOf(key) < 0) return Promise.resolve(null);
      let slot = slots.get(key);
      if (!slot) {
        slot = whenInit().then((got) => {
          if (!got) return null;
          if (stubs.indexOf(key) >= 0) return namespaceOf(key);
          if (got.grants.has(key)) return key === "sample" ? loadSample().then(() => namespaceOf(key)) : key === "mcp" ? loadMcp().then(() => namespaceOf(key)) : namespaceOf(key);
          if (got.capWants && got.usable.includes(key)) return want(key);
          return null;
        });
        if (boot.debug) slot.then((ns) => ns || post({ __open_artifacts_console: true, level: "warn", text: `use(${name}) → null` }));
        slots.set(key, slot);
      }
      return slot;
    }
    const openArtifacts = { __openArtifactsFrame: true, contract: boot.contract, use };
    for (const g of grants) {
      const ns = namespaceOf(g);
      if (ns) openArtifacts[g] = ns;
    }
    if (grants.indexOf("artifact") >= 0) openArtifacts.self = namespaceOf("artifact");
    openArtifacts.hot = hot;
    for (const s of stubs) openArtifacts[s] = namespaceOf(s);
    Object.defineProperty(window, "openArtifacts", { value: Object.freeze(openArtifacts), configurable: false, writable: false, enumerable: false });
    if (!Object.prototype.hasOwnProperty.call(window, "claude")) {
      Object.defineProperty(window, "claude", { value: w.openArtifacts, configurable: true, writable: false, enumerable: false });
    }
    if (!Object.prototype.hasOwnProperty.call(window, "openArtifact")) {
      Object.defineProperty(window, "openArtifact", { value: w.openArtifacts, configurable: true, writable: false, enumerable: false });
    }
    if (boot.debug && framed) {
      const relay = (level, args) => {
        const text = Array.prototype.map.call(args, (a) => {
          if (a instanceof Error) return a.stack || a.message;
          if (typeof a === "string") return a;
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        }).join(" ").slice(0, 4e3);
        post({ __open_artifacts_console: true, level, text });
      };
      for (const level of ["error", "warn"]) {
        const orig = console[level];
        console[level] = (...args) => {
          relay(level, args);
          orig.apply(console, args);
        };
      }
      window.addEventListener("error", (ev) => relay("error", [ev.error || ev.message]));
      window.addEventListener("unhandledrejection", (ev) => relay("error", ["unhandled rejection:", ev.reason]));
    }
    function loadBehaviorsAgain(tries = 0) {
      if (tries >= MAX_BEHAVIOR_TRIES) return;
      setTimeout(() => {
        const script = document.createElement("script");
        script.src = PAGE_SRC;
        script.addEventListener("error", () => loadBehaviorsAgain(tries + 1));
        for (const over of ["load", "error"]) script.addEventListener(over, () => script.remove());
        (document.head || document.documentElement).append(script);
      }, BEHAVIOR_WAIT_MS * 2 ** tries);
    }
    const onBehaviorsLost = (ev) => {
      if (!(ev.target instanceof HTMLScriptElement) || ev.target.getAttribute("src") !== PAGE_SRC) return;
      window.removeEventListener("error", onBehaviorsLost, true);
      loadBehaviorsAgain();
    };
    window.addEventListener("error", onBehaviorsLost, true);
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) return;
      for (const id of [...dbSubs.keys()]) dbCall("unsubscribe", { sub: id }).catch(() => {
      });
      dbSubs.clear();
      sampleModule?.pagehide();
      mcpModule?.pagehide();
    });
    connect();
    const signalReady = () => post({ __frame_ready: true, gate: "init" });
    if (document.readyState === "complete") setTimeout(signalReady, 0);
    else window.addEventListener("load", signalReady, { once: true });
  })();
})();
