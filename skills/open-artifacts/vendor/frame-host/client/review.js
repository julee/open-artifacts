"use strict";
(() => {
  // packages/server-sdk/src/frame/client/review.ts
  (() => {
    "use strict";
    const w = window;
    const MAX_EVENTS = 50;
    const MAX_ERRORS = 10;
    const MAX_OUTLINE_CHARS = 9e3;
    const VIEW_LINES = 16;
    const PART_LINES = 45;
    const MAX_CLIPPED_ELEMENTS = 6;
    const MEASURE_MS = 150;
    const MAX_CUTS = 40;
    const CUT_OFF = "text is cut off in ";
    const INTO_MARGIN = "text runs into the bottom margin of ";
    const LANDMARKS = "header,nav,main,section,article,aside,footer,h1,h2,h3,table,form,canvas,svg,img,button";
    const TEXT_HOLDERS = "h1,h2,h3,h4,p,a,button,li,td,th,label";
    const EDITABLE = "textarea,[contenteditable]";
    const NOT_MEASURED = "svg,script,style,textarea,select,[role=img],[aria-hidden=true],[inert],[contenteditable]:not([contenteditable=false])";
    const BOTTOM_MARGIN = 24;
    const INTO_BOTTOM_MARGIN = 0.4;
    const FAINT = 0.35;
    const MAX_DEPTH = 64;
    const MOVES = /transform|translate|rotate|scale|height|width|top|left|right|bottom|margin|inset|grid|font/i;
    const squash = (text) => (text ?? "").replace(/\s+/g, " ").trim();
    const clip = (text, max) => {
      const flat = squash(text);
      return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
    };
    const shown = (el) => el.getClientRects().length > 0;
    const px = (value) => parseFloat(value) || 0;
    const isSet = (value) => !!value && value !== "none";
    const hides = (overflow) => overflow === "hidden" || overflow === "clip";
    const scrolls = (overflow) => overflow === "auto" || overflow === "scroll";
    function pathOf(start) {
      const steps = [];
      for (let el = start; el && el !== document.documentElement && steps.length < 12; el = el.parentElement) {
        if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) {
          steps.unshift(`#${el.id}`);
          break;
        }
        let nth = 1;
        for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) if (sib.tagName === el.tagName) nth++;
        steps.unshift(`${el.tagName.toLowerCase()}:nth-of-type(${nth})`);
      }
      return steps.join(" > ") || "html";
    }
    function wordsOf(el) {
      if (el.ownerDocument.designMode === "on" || el.closest(EDITABLE) || el.querySelector(EDITABLE)) return "";
      return el instanceof HTMLElement ? el.innerText : el.textContent ?? "";
    }
    const labelOf = (el) => clip(el.getAttribute("aria-label") || el.getAttribute("alt") || wordsOf(el), 48) || el.tagName.toLowerCase();
    function first(selector) {
      if (typeof selector !== "string" || !selector) return null;
      try {
        return [...document.querySelectorAll(selector)].find(shown) ?? null;
      } catch {
        return null;
      }
    }
    function overflowsHidden(el) {
      const style = getComputedStyle(el);
      if (el.clientWidth <= 4 || style.textOverflow === "ellipsis" || !squash(el.textContent)) return false;
      return hides(style.overflowX) && el.scrollWidth > el.clientWidth + 2 || hides(style.overflowY) && el.scrollHeight > el.clientHeight + 2;
    }
    function describe(el) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const classes = el.classList.length ? ` .${clip(el.classList.value, 40)}` : "";
      const at = `@${Math.round(box.left)},${Math.round(box.top + scrollY)} ${Math.round(box.width)}x${Math.round(box.height)}`;
      const type = `${style.display} ${style.fontWeight} ${style.fontSize} ${style.color} on ${style.backgroundColor}`;
      return `${pathOf(el)}${classes} ${at} ${type}${overflowsHidden(el) ? " CLIPPED" : ""} "${labelOf(el)}"`;
    }
    function outline(part) {
      const inView = (el) => {
        const box = el.getBoundingClientRect();
        return box.bottom > 0 && box.top < innerHeight && el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
      };
      const els = part ? [part, ...part.querySelectorAll(":not(svg *)")].filter(shown).slice(0, PART_LINES) : [...document.querySelectorAll(LANDMARKS)].filter((el) => shown(el) && inView(el)).slice(0, VIEW_LINES);
      const head = `Scrolled to ${Math.round(scrollY)} of ${document.documentElement.scrollHeight}`;
      return [head, ...els.map(describe)].join("\n").slice(0, MAX_OUTLINE_CHARS);
    }
    function isMoved(style) {
      if (isSet(style.translate) || isSet(style.rotate)) return true;
      if (!isSet(style.transform)) return false;
      const { is2D, a, b, c, d, e, f } = new DOMMatrixReadOnly(style.transform);
      return !is2D || b !== 0 || c !== 0 || e !== 0 || f !== 0 || a <= 0 || d <= 0;
    }
    function inkOf(style) {
      if (style.backgroundClip === "text") return 1;
      const alpha = style.webkitTextFillColor.match(/(?:^rgba\(.*,|\/)\s*([\d.]+)\)$/);
      return alpha ? Number(alpha[1]) : 1;
    }
    function surroundingsOf(el, moving, known) {
      if (known.has(el)) return known.get(el);
      const root = document.documentElement;
      const rootStyle = getComputedStyle(root);
      const bodyIsViewport = rootStyle.overflowX === "visible" && rootStyle.overflowY === "visible";
      const out = { clippers: [], margins: [], foot: Infinity };
      const page = root.getBoundingClientRect();
      let opacity = inkOf(getComputedStyle(el));
      let depth = 0;
      let nearest = true;
      let shifted = false;
      let parks = false;
      let freeX = true;
      let freeY = true;
      let placed = false;
      let result = out;
      for (let at = el; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        opacity *= Number(style.opacity || 1);
        if (moving.has(at) || style.display === "none" || opacity < FAINT || ++depth > MAX_DEPTH) {
          result = null;
          break;
        }
        const moved = isMoved(style);
        const containing = style.position !== "static" || moved || isSet(style.transform);
        if (at === root) {
          const x = freeX && hides(bodyIsViewport && document.body ? getComputedStyle(document.body).overflowX : rootStyle.overflowX);
          if (x) out.clippers.push({ el: at, box: new DOMRect(-scrollX, -scrollY, root.clientWidth, innerHeight), room: innerHeight, x, y: false, trims: scrollX !== 0, capped: true, parks });
        } else if (!(placed && !containing) && !/^(?:inline|contents)$/.test(style.display) && !(at === document.body && bodyIsViewport)) {
          const box = at.getBoundingClientRect();
          const scale = box.height / (at.offsetHeight || box.height || 1) || 1;
          const evenly = Math.abs(box.width / (at.offsetWidth || box.width || 1) - scale) < 0.02;
          const padBottom = px(style.paddingBottom) * scale;
          const isMargin = px(style.paddingBottom) >= BOTTOM_MARGIN;
          if (nearest) out.foot = isMargin && at.scrollHeight > at.clientHeight + 2 ? Infinity : box.bottom - padBottom;
          nearest = false;
          if (isMargin && evenly && !shifted) out.margins.push({ bottom: box.bottom, limit: box.bottom - padBottom * (1 - INTO_BOTTOM_MARGIN) });
          const x = freeX && hides(style.overflowX);
          const y = freeY && hides(style.overflowY);
          if ((x || y) && (box.right <= page.left || box.left >= page.right)) {
            result = null;
            break;
          }
          if (x || y) {
            const masked = isSet(style.maskImage) || isSet(style.scrollSnapType);
            out.clippers.push({
              el: at,
              box,
              room: box.height - px(style.paddingTop) * scale - padBottom,
              x,
              y,
              parks,
              trims: masked || at.scrollLeft !== 0 || style.textOverflow === "ellipsis",
              capped: masked || at.scrollTop > 0 || isSet(style.maxHeight) || isSet(style.webkitLineClamp)
            });
          }
          if (scrolls(style.overflowX) && at.scrollWidth > at.clientWidth) freeX = false;
          if (scrolls(style.overflowY) && at.scrollHeight > at.clientHeight) freeY = false;
        }
        if (containing) placed = false;
        if (style.position === "absolute") placed = parks = shifted = true;
        if (px(style.marginBottom) < 0 || px(style.top) || px(style.bottom)) shifted = true;
        if (style.position === "fixed" || moved) break;
      }
      known.set(el, result);
      return result;
    }
    function cutBy(line, { clippers, margins, foot }) {
      const slack = line.height * 0.3;
      for (const c of clippers) {
        const { box } = c;
        const pastX = c.x && (line.right - slack > box.right || line.left + slack < box.left);
        const pastY = c.y && (line.bottom - slack > box.bottom || line.top + slack < box.top);
        const besideX = box.width < line.height || line.right <= box.left + slack || line.left >= box.right - slack;
        const besideY = c.el !== document.documentElement && (line.top >= box.bottom - slack || line.bottom <= box.top + slack);
        const roomy = c.room > line.height * 3;
        if (pastY && !c.capped && !besideX && (besideY ? roomy && !c.parks : c.room > line.height / 2)) return [c.el, CUT_OFF];
        if (pastX && !besideX && !besideY && !c.trims) return [c.el, CUT_OFF];
        if (pastX || pastY) return null;
        const reach = Math.min(line.bottom, foot);
        if (c.y && !c.capped && !besideX && roomy && margins.some(({ bottom, limit }) => Math.abs(bottom - box.bottom) < slack && reach > limit)) return [c.el, INTO_MARGIN];
      }
      return null;
    }
    function cutText() {
      const until = performance.now() + MEASURE_MS;
      const moving = /* @__PURE__ */ new Set();
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect) || effect.pseudoElement || animation.playState === "finished") continue;
        if (MOVES.test(Object.keys(effect.getKeyframes()[0] ?? {}).join())) moving.add(effect.target);
      }
      const found = /* @__PURE__ */ new Map();
      const known = /* @__PURE__ */ new Map();
      const range = document.createRange();
      const texts = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node && found.size < MAX_CUTS; node = texts.nextNode()) {
        if (performance.now() > until) return null;
        const text = node.nodeValue ?? "";
        const holder = node.parentElement;
        if (!holder || text.length > 2e4 || !/[\p{L}\p{N}]/u.test(text) || holder.closest(NOT_MEASURED)) continue;
        if (holder.checkVisibility?.({ visibilityProperty: true, contentVisibilityAuto: true }) === false) continue;
        const round = surroundingsOf(holder, moving, known);
        if (!round?.clippers.length) continue;
        range.setStart(node, 0);
        range.setEnd(node, text.trimEnd().length);
        for (const line of range.getClientRects()) {
          const cut = line.width > 0 ? cutBy(line, round) : null;
          if (cut && found.get(cut[0]) !== CUT_OFF) found.set(cut[0], cut[1]);
        }
      }
      if (found.size >= MAX_CUTS || document.fonts?.status === "loading") return null;
      return [...found].map(([el, what]) => what + pathOf(el));
    }
    w.__openArtifactsReview?.(({ send, errors: early }) => {
      const errors = early.map((e) => clip(e, 200)).slice(-MAX_ERRORS);
      const events = [];
      const noteError = (error) => {
        errors.push(clip(error instanceof Error ? error.message : String(error), 200));
        errors.splice(0, errors.length - MAX_ERRORS);
      };
      const note = (kind, what) => {
        const last = events[events.length - 1];
        if (last?.kind === kind && (kind === "scroll" || last.what === what)) events.pop();
        events.push({ at: Date.now(), kind, what });
        events.splice(0, events.length - MAX_EVENTS);
      };
      addEventListener("error", (ev) => noteError(ev.message));
      addEventListener("unhandledrejection", (ev) => noteError(ev.reason));
      addEventListener("scrollend", () => note("scroll", `to ${Math.round(scrollY)}px`), { passive: true });
      addEventListener(
        "click",
        (ev) => {
          const at = ev.composedPath()[0];
          if (ev.isTrusted && at instanceof Element) note("click", `${pathOf(at)} "${labelOf(at)}"`);
        },
        true
      );
      addEventListener(
        "change",
        (ev) => {
          const t = ev.target;
          if (!ev.isTrusted || !(t instanceof Element)) return;
          let value;
          if (t instanceof HTMLSelectElement) value = t.selectedOptions[0]?.text;
          else if (t instanceof HTMLInputElement) value = /^(checkbox|radio)$/.test(t.type) ? String(t.checked) : t.type === "range" ? t.value : void 0;
          note("change", `${pathOf(t)}${value === void 0 ? "" : ` to ${clip(value, 60)}`}`);
        },
        true
      );
      function problems(measure) {
        const out = [];
        const width = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > width + 1) {
          const wide = [...document.body?.querySelectorAll(":not(svg *)") ?? []].find((el) => el.getBoundingClientRect().right > width + 1);
          out.push(`the page scrolls sideways at ${width}px wide${wide ? `, because of ${pathOf(wide)}` : ""}`);
        }
        let clipped = 0;
        for (const el of document.body?.querySelectorAll(TEXT_HOLDERS) ?? []) {
          if (clipped >= MAX_CLIPPED_ELEMENTS) break;
          if (overflowsHidden(el)) {
            clipped++;
            out.push(CUT_OFF + pathOf(el));
          }
        }
        if (measure) out.push(...cutText() ?? []);
        return [...new Set(out)];
      }
      let before = null;
      return (command) => {
        const answer = (value) => send({ __fr: { op: "answer", n: command.n, value } });
        const baseline = before ??= problems(false);
        switch (command.op) {
          case "on":
            send({ __fr: { op: "ready" } });
            break;
          case "stale":
            if (command.leaving !== true) send({ __fr: { op: "ready" } });
            break;
          case "view": {
            const theme = document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "");
            const now = Date.now();
            answer({
              w: innerWidth,
              h: innerHeight,
              dark: theme === "dark",
              outline: outline(null),
              events: events.splice(0).map((e) => ({ t: Math.round((now - e.at) / 1e3), kind: e.kind, what: e.what })),
              errors: [...errors]
            });
            break;
          }
          case "look": {
            const part = first(command.path);
            answer({
              outline: command.path && !part ? "Nothing visible matches." : outline(part),
              overflow: problems(true),
              errors: [...errors]
            });
            break;
          }
          case "check": {
            const known = Array.isArray(command.known) ? command.known.map(String) : baseline;
            answer({ problems: [...errors.splice(0).map((e) => `script error: ${e}`), ...problems(true).filter((p) => !known.includes(p))] });
            break;
          }
          case "problems":
            answer([...errors.map((e) => `script error: ${e}`), ...problems(true)]);
            break;
          default:
            break;
        }
      };
    });
  })();
})();
