"use strict";
(() => {
  // packages/server-sdk/src/frame/client/print/boxes.ts
  var PICTURES = "canvas, svg, img, video, iframe";
  var childrenOf = (element) => [...element.querySelectorAll(":scope > *")];
  var bodyElements = () => [...document.querySelectorAll("body, body *")];
  function ancestors(element) {
    const found = [];
    for (let at = element.parentElement; at && at !== document.documentElement; at = at.parentElement) found.push(at);
    return found;
  }
  var mentions = (value, ...words2) => words2.some((word) => value.includes(word));
  var isSeen = (element) => element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
  var scrolls = (overflow) => /auto|scroll/.test(overflow);
  var cutsOff = (overflow) => /hidden|clip/.test(overflow);
  var holdsBack = (element) => getComputedStyle(element).overflowY !== "visible" && element.scrollHeight > element.clientHeight + 1;
  function clippers(element) {
    const isWindow = [document.documentElement, document.body].some((each) => getComputedStyle(each).overflowY === "visible");
    return ancestors(element).filter((at) => !(isWindow && at === document.body) && getComputedStyle(at).overflowY !== "visible");
  }
  var isPlaced = ({ position }) => /absolute|fixed/.test(position);
  var isInFlow = (style) => !isPlaced(style) && ["none", ""].includes(style.float);
  var paints = ({ backgroundColor, backgroundImage }) => !/^(?:rgba\(0, 0, 0, 0\)|transparent|)$/.test(backgroundColor) || !/^(?:none|)$/.test(backgroundImage);
  var laysOutChildren = ({ display }) => /flex|grid/.test(display);
  var hasText = (element) => /\S/.test(element.textContent ?? "");
  var hasOwnText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? ""));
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
  var bottomOf = (element) => element.getBoundingClientRect().bottom + scrollY;
  var pageHeight = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  var zoomOf = (element) => Number(getComputedStyle(element).zoom) || 1;
  var wholeZoomOf = (element) => [element, ...ancestors(element)].reduce((zoom, at) => zoom * zoomOf(at), 1);
  function shadowRoots(root = document) {
    const found = [];
    for (const { shadowRoot } of root.querySelectorAll("*")) if (shadowRoot instanceof ShadowRoot) found.push(shadowRoot, ...shadowRoots(shadowRoot));
    return found;
  }
  var documentAndShadows = () => [document, ...shadowRoots()];
  function heightValue(element, height) {
    const style = getComputedStyle(element);
    if (style.boxSizing === "border-box") return `${Math.max(0, height)}px`;
    const around2 = [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth];
    return `${Math.max(0, around2.reduce((left, edge) => left - (parseFloat(edge) || 0), height))}px`;
  }
  var isWebKit = () => CSS.supports("-webkit-column-axis", "vertical");
  var isAppleBrowser = () => navigator.vendor.startsWith("Apple");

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
  function brightness(color) {
    const [red, green, blue] = channelsOf(color);
    const linear = (channel) => (channel / 255) ** 2.2;
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
  }
  function contrast(one, other) {
    const [first, second] = [brightness(one) + 0.05, brightness(other) + 0.05];
    return Math.max(first, second) / Math.min(first, second);
  }
  var gradientColors = (image) => image.match(/\b[a-z-]{3,12}\([^()]*\)/g)?.filter((text) => CSS.supports("color", text)) ?? [];

  // packages/server-sdk/src/frame/client/print/light.ts
  function onColorScheme(changes, apply) {
    apply();
    changes.listen(matchMedia("(prefers-color-scheme: dark)"), "change", apply);
  }
  function askForLight(changes) {
    const root = document.documentElement;
    const { theme } = root.dataset;
    const { colorScheme } = root.style;
    const colors = document.querySelector("canvas") ? "system" : "light";
    changes.add(() => root.style.colorScheme = colorScheme);
    const isDarkBySwitch = theme === "dark" && colorScheme === "dark";
    if (colors === "light" && (!theme || isDarkBySwitch)) {
      root.dataset.theme = "light";
      if (isDarkBySwitch) root.style.colorScheme = "";
      changes.add(() => {
        if (theme) root.dataset.theme = theme;
        else delete root.dataset.theme;
      });
    }
    const declared = getComputedStyle(root).colorScheme;
    const supported = declared && declared !== "normal" ? declared : document.querySelector("meta[name=color-scheme]")?.content ?? "";
    if (supported.includes("light")) {
      const staysDark = colors === "system" && supported.includes("dark") && matchMedia("(prefers-color-scheme: dark)").matches;
      root.style.colorScheme = staysDark ? "dark" : "light";
    }
    return colors;
  }
  function groundColor() {
    const { clientWidth, clientHeight } = document.documentElement;
    const fills = (element) => {
      const { width, height } = element.getBoundingClientRect();
      return width >= clientWidth - 1 && height >= clientHeight - 1;
    };
    for (const element of [document.documentElement, ...bodyElements().slice(0, 200)]) {
      if (element !== document.documentElement && element !== document.body && !fills(element)) continue;
      const { backgroundColor, backgroundImage } = getComputedStyle(element);
      if (backgroundImage.includes("url(")) return null;
      const color = [...gradientColors(backgroundImage), backgroundColor].find((each) => channelsOf(each)[3] === 255);
      if (color) return color;
    }
    return null;
  }
  function backToDark(hadSwitch) {
    const { dataset, style } = document.documentElement;
    if (dataset.theme === "dark") return false;
    const look = () => {
      const ground2 = groundColor();
      return [ground2, ground2 === null ? getComputedStyle(document.body).color : ""];
    };
    const [ground, text] = look();
    const isDark = ground === null ? isLight(text) : !isLight(ground);
    if (!isDark) return false;
    dataset.theme = "dark";
    if (look().join() !== [ground, text].join()) {
      dataset.theme = "light";
      return false;
    }
    if (hadSwitch) style.colorScheme = "dark";
    return true;
  }
  function paintGround(height, changes) {
    const ground = document.createElement("div");
    Object.assign(ground.style, { position: "absolute", inset: "0 0 auto", height: `${height}px`, zIndex: "-2147483647" });
    onColorScheme(changes, () => {
      let paint = "Canvas";
      for (const element of [document.body, document.documentElement]) {
        const { background, backgroundColor, backgroundImage } = getComputedStyle(element);
        if (backgroundImage !== "none" || channelsOf(backgroundColor)[3] > 0) paint = background;
      }
      ground.style.background = paint;
    });
    document.documentElement.append(ground);
    changes.add(() => ground.remove());
  }
  function hasFadesSafariSpoils() {
    if (!isAppleBrowser() || isLight(getComputedStyle(document.body).color)) return false;
    return [...document.querySelectorAll("*")].some(
      (element) => [void 0, "::before", "::after"].some((pseudo) => {
        const { backgroundImage } = getComputedStyle(element, pseudo);
        return backgroundImage.includes("gradient(") && gradientColors(backgroundImage).some((color) => channelsOf(color)[3] < 255);
      })
    );
  }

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

  // packages/server-sdk/src/frame/client/print/columns.ts
  var ONE_COLUMN = "--oa-one-column";
  var WALL = "--oa-card-wall";
  var MARK_RULES = `:where([style*="${ONE_COLUMN}"]:not([hidden])){display:flow-root}:where([style*="${WALL}"]:not([hidden])){display:grid}`;
  function* around(element) {
    let at = element;
    while (at) {
      const root = at.getRootNode();
      at = at.assignedSlot ?? at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
      if (at instanceof HTMLElement) yield at;
    }
  }
  var isUnset = (value) => value === "" || value === "none";
  var groundOf = (element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return channelsOf(backgroundColor)[3] === 0 && isUnset(backgroundImage) ? "" : `${backgroundColor} ${backgroundImage}`;
  };
  function showsItsEnd(element) {
    const ground = groundOf(element);
    const isPageGround = element === document.body && ["", ground].includes(groundOf(document.documentElement));
    if (ground && !isPageGround) return true;
    const { borderLeftWidth, borderRightWidth, borderBottomWidth, boxShadow, outlineStyle } = getComputedStyle(element);
    if ([borderLeftWidth, borderRightWidth, borderBottomWidth].some((width) => parseFloat(width) > 0) || !isUnset(boxShadow) || !isUnset(outlineStyle)) return true;
    return ["::before", "::after"].some((pseudo) => {
      const { content, position } = getComputedStyle(element, pseudo);
      return !/^(?:none|normal|)$/.test(content) && position !== "static";
    });
  }
  function isFigure(element) {
    if (element.getBoundingClientRect().height <= 48) return false;
    const { aspectRatio, backgroundImage, backgroundSize } = getComputedStyle(element);
    if (element.matches(PICTURES) || aspectRatio !== "auto" || backgroundImage.includes("gradient")) return true;
    return !isUnset(backgroundImage) && mentions(backgroundSize, "cover", "contain", "%");
  }
  function readColumns(box) {
    const style = getComputedStyle(box);
    const gap = parseFloat(style.columnGap === "normal" ? style.fontSize : style.columnGap);
    const inner = box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const count = Math.min(Number(style.columnCount) || Infinity, Math.floor((inner + gap) / (parseFloat(style.columnWidth) + gap)) || Infinity);
    const inside = [...box.querySelectorAll("*")];
    const figures = inside.filter(isFigure);
    const parts = childrenOf(box).filter((part) => part.getClientRects().length > 0);
    const track = (inner - gap * (count - 1)) / count;
    const isCard = (part) => {
      const partStyle = getComputedStyle(part);
      if (!isInFlow(partStyle) || 2 * part.getBoundingClientRect().width <= track) return false;
      if (partStyle.columnSpan === "all") return true;
      return part.offsetHeight <= box.clientHeight + 1 && (showsItsEnd(part) || figures.some((figure) => part.contains(figure)));
    };
    const hasLooseText = [...box.childNodes].some((node) => node instanceof Text && /\S/.test(node.data));
    const hasShadow = [box, ...inside].some((element) => element.shadowRoot || element.localName === "slot");
    const isWall = parts.length > 1 && !hasLooseText && parts.every(isCard);
    return {
      box,
      gap,
      count,
      parts: parts.map((element) => ({ element, height: element.offsetHeight })),
      pictures: inside.filter((element) => element.matches(PICTURES)).map((element) => ({ element, width: element.getBoundingClientRect().width })),
      kind: hasShadow ? null : figures.length === 0 ? "text" : isWall ? "wall" : null
    };
  }
  function showWithoutColumns({ box, parts, gap, count, kind }, changes) {
    changes.force(box, { "column-count": "auto", "column-width": "auto" });
    if (getComputedStyle(box).display === "block") changes.force(box, { [ONE_COLUMN]: "1" });
    for (const element of box.querySelectorAll("*")) {
      const { breakAfter, breakBefore } = getComputedStyle(element);
      if (breakAfter === "column") changes.force(element, { "break-after": "auto" });
      if (breakBefore === "column") changes.force(element, { "break-before": "auto" });
    }
    if (kind !== "wall") return;
    changes.force(box, { [WALL]: "1", "grid-template-columns": `repeat(${count}, minmax(0, 1fr))`, "align-items": "start", "row-gap": "0px", "column-gap": `${gap}px` });
    for (const { element } of parts) if (getComputedStyle(element).columnSpan === "all") changes.force(element, { "grid-column": "1 / -1" });
  }
  function isWellShown({ box, parts, pictures, kind }) {
    if (kind !== "text") return getComputedStyle(box).display === "grid";
    const isLonger = parts.some(({ element, height }) => element.offsetHeight > height + 1);
    const isWider = pictures.some(({ element, width }) => element.getBoundingClientRect().width > width + 1);
    return !isLonger && !isWider;
  }
  var hidden = (element) => element.scrollHeight - element.clientHeight;
  var covers = (one, other) => Math.max(one.top - other.top, other.bottom - one.bottom) <= 1;
  var isAboveOrBelow = (one, other) => sharedSize(one, other)[0] > 1;
  var Surroundings = class {
    #boxes;
    #outer;
    #all;
    /** What stands in the flow of the page, down to what scrolls or has columns itself. */
    #flow = [];
    #before;
    #hidden;
    #places;
    constructor(boxes) {
      this.#boxes = boxes;
      this.#outer = new Map(boxes.map((box) => [box, [...around(box)]]));
      this.#all = new Set([...this.#outer.values()].flat());
      this.#collect(document.body);
      const held = [...boxes, ...this.#all];
      this.#before = this.#measure();
      this.#hidden = new Map(held.map((element) => [element, hidden(element)]));
      this.#places = held.map((element) => ({ element, left: element.scrollLeft, top: element.scrollTop }));
    }
    /** Opens what scrolls around the columns, as it will be on paper. */
    open(changes) {
      for (const element of this.#all) if (element !== document.documentElement && element.getRootNode() === document && hidden(element) > 0 && scrolls(getComputedStyle(element).overflowY)) changes.force(element, { height: "auto", "max-height": "none" });
    }
    scrollBack() {
      for (const { element, left, top } of this.#places) element.scrollTo({ left, top, behavior: "instant" });
    }
    /** Whether something shrinks, is cut off, or lies on something else now. `mains`: the boxes the page is shown in, which grow. */
    isSpoiled(mains) {
      const now = this.#measure();
      const boxes = new Set(this.#boxes);
      const before = (element) => this.#before.get(element);
      if (this.#flow.some((element) => !this.#all.has(element) && !boxes.has(element) && now.get(element).height < before(element).height - 1)) return true;
      return this.#boxes.some((box) => {
        if (this.#hidesMore(box)) return true;
        const outer = this.#outer.get(box);
        const main = outer.findIndex((element) => mains.has(element));
        if (outer.slice(0, main === -1 ? void 0 : main).some((element) => this.#cuts(element, box, now))) return true;
        return this.#flow.some((other) => {
          if (other === box || outer.includes(other) || !isAboveOrBelow(before(other), before(box))) return false;
          if (covers(before(other), before(box))) return !covers(now.get(other), now.get(box));
          const [, sharedNow] = sharedSize(now.get(other), now.get(box));
          return sharedNow > Math.max(0, sharedSize(before(other), before(box))[1]) + 1;
        });
      });
    }
    #cuts(outer, box, now) {
      const { overflowX, overflowY } = getComputedStyle(outer);
      if (cutsOff(overflowX) && box.offsetWidth > outer.clientWidth + 1) return true;
      const [was, is] = [this.#before.get(outer), now.get(outer)];
      if (!was || !is) return false;
      const hasEnd = overflowY !== "visible" || showsItsEnd(outer);
      const held = covers(was, this.#before.get(box)) || cutsOff(overflowY);
      if (hasEnd && held && !covers(is, now.get(box))) return true;
      if (!this.#hidesMore(outer)) return false;
      return hasEnd || this.#flow.some((other) => !outer.contains(other) && this.#before.get(other).top >= was.bottom - 1 && isAboveOrBelow(this.#before.get(other), was));
    }
    #hidesMore(element) {
      return hidden(element) > (this.#hidden.get(element) ?? 0) + 1;
    }
    #measure() {
      return new Map([...this.#flow, ...this.#boxes].map((element) => [element, element.getBoundingClientRect()]));
    }
    #collect(element) {
      const isAround = this.#all.has(element);
      const { position, display, overflowY } = getComputedStyle(element);
      if (!isAround && (/fixed|sticky/.test(position) || !isSeen(element) && display !== "contents")) return;
      this.#flow.push(element);
      if (!isAround && (overflowY !== "visible" || this.#boxes.includes(element))) return;
      const inShadow = element.shadowRoot ? [...element.shadowRoot.children].filter((child) => child instanceof HTMLElement) : [];
      for (const child of [...childrenOf(element), ...inShadow]) this.#collect(child);
    }
  };
  var TextColumns = class {
    #folded = new Changes();
    /** Shows the page without columns, unless that would spoil something. `opens`: what scrolls around them will be open. */
    unfold(mains, opens) {
      this.fold();
      if (!isAppleBrowser()) return;
      const boxes = documentAndShadows().flatMap((root) => [...root.querySelectorAll("*")]).filter((element) => element instanceof HTMLElement && hasColumns(element));
      if (boxes.length === 0) return;
      const surroundings = new Surroundings(boxes);
      const columned = boxes.map(readColumns);
      this.#folded.sheet(MARK_RULES);
      for (const each of columned) showWithoutColumns(each, this.#folded);
      const opened = new Changes();
      const isWell = columned.every(isWellShown);
      if (opens) surroundings.open(opened);
      const isSpoiled = !isWell || surroundings.isSpoiled(mains);
      opened.undo();
      if (!isSpoiled) return;
      this.fold();
      surroundings.scrollBack();
    }
    /** The columns as the page has them. */
    fold() {
      this.#folded.undo();
    }
  };

  // packages/server-sdk/src/frame/client/print/scrollers.ts
  var isField = (element) => element.matches("textarea, select");
  var hasPartBelow = (box) => [...box.querySelectorAll("*")].some((part) => part.offsetParent === box && part.offsetTop + part.offsetHeight > box.clientHeight && getComputedStyle(part).position === "absolute");
  function openScrollers(changes, opened, leaves) {
    let known;
    do {
      known = opened.size;
      for (const box of bodyElements()) {
        const style = styleOf(box);
        if (!style || isField(box) || leaves(box) || box.scrollHeight <= box.clientHeight || !scrolls(getComputedStyle(box).overflowY)) continue;
        const isNew = !opened.has(box);
        const { clientHeight } = box;
        const { height } = getComputedStyle(box);
        if (isNew) {
          opened.add(box);
          const before = ["height", "max-height", "min-height"].map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
          changes.add(() => before.forEach((declaration) => style.setProperty(...declaration)));
        }
        style.setProperty("height", "auto");
        style.setProperty("max-height", "none");
        if (isNew && box.clientHeight < clientHeight && hasPartBelow(box)) style.setProperty("min-height", height);
      }
    } while (opened.size > known);
  }
  var SCROLLED_PAGE = 1.25;
  var MAIN_SHARE = 0.3;
  function mainScrollers(windowHeight) {
    if (pageHeight() > windowHeight * SCROLLED_PAGE) return [];
    const least = windowHeight * MAIN_SHARE;
    return bodyElements().filter((box) => {
      if (box.clientHeight < least || !box.firstChild || isField(box) || box.closest("svg") || !isSeen(box)) return false;
      const { overflowY } = getComputedStyle(box);
      if (!scrolls(overflowY) && (!cutsOff(overflowY) || holdsBack(box))) return false;
      const around2 = clippers(box);
      if (around2.some((at) => !scrolls(getComputedStyle(at).overflowY) && at.scrollHeight > 2 * at.clientHeight)) return false;
      const visible = { top: 0, left: 0, right: innerWidth, bottom: windowHeight };
      for (const rect of [box, ...around2].map((at) => at.getBoundingClientRect())) {
        visible.top = Math.max(visible.top, rect.top);
        visible.left = Math.max(visible.left, rect.left);
        visible.right = Math.min(visible.right, rect.right);
        visible.bottom = Math.min(visible.bottom, rect.bottom);
      }
      return visible.right > visible.left && visible.bottom - visible.top >= least;
    });
  }
  var isCut = (box) => holdsBack(box) || clippers(box).some((at) => bottomOf(at) + 1 < bottomOf(box));
  function drawsOnlyRowsInView(box, gap) {
    if (getComputedStyle(box).flexDirection.includes("reverse")) return false;
    const spans = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Element) {
        if (node.matches(PICTURES) || node.childElementCount === 0 && node.clientHeight <= gap) spans.push(node.getBoundingClientRect());
      } else if (node.nodeValue?.trim()) {
        range.selectNodeContents(node);
        spans.push(range.getBoundingClientRect());
      }
    }
    const drawn = spans.filter(({ top, bottom }) => bottom > top).sort((one, other) => one.top - other.top);
    if (drawn.length === 0) return false;
    const rect = box.getBoundingClientRect();
    const scale = rect.height / box.offsetHeight || 1;
    const start = rect.top - box.scrollTop * scale;
    const end = start + box.scrollHeight * scale;
    let at = start;
    let [widest, empty] = [0, 0];
    for (const { top, bottom } of [...drawn, { top: end, bottom: end }]) {
      const space = top - at;
      widest = Math.max(widest, space);
      if (space > gap / 2) empty += space;
      at = Math.max(at, bottom);
    }
    return widest > gap && empty > (end - start) / 2;
  }
  var numbersIn = (value) => value?.match(/-?[\d.]+/g)?.map(Number) ?? [];
  function isMoved({ transform, translate, scale, rotate }) {
    if (transform && transform !== "none" && !new DOMMatrixReadOnly(transform).isIdentity) return true;
    return [...numbersIn(translate), ...numbersIn(rotate)].some((amount) => amount !== 0) || numbersIn(scale).some((factor) => factor !== 1);
  }
  var hasSizeOfItsOwn = (style) => isMoved(style) || `${style.contain} ${style.containerType}`.split(/\s+/).some((word) => word === "size" || word === "strict");
  function hasSomethingBelow(box) {
    const { top, right, bottom, left } = box.getBoundingClientRect();
    const isNextToEnd = (rect) => rect.height > 0 && rect.top > top + 1 && rect.bottom > bottom - 2 && rect.right > left + 1 && rect.left < right - 1;
    const isFixed = (element) => [element, ...ancestors(element)].some((at) => getComputedStyle(at).position === "fixed" && !at.contains(box));
    const others = [...document.body.querySelectorAll("*")].filter((element) => !element.contains(box) && !box.contains(element));
    return others.some((element) => isNextToEnd(element.getBoundingClientRect()) && !isFixed(element));
  }
  function canGrow(element) {
    const style = getComputedStyle(element);
    if (!styleOf(element) || /paint|content/.test(style.contain) || hasSizeOfItsOwn(style)) return false;
    return !isPlaced(style) || element.clientWidth >= innerWidth / 2 && !hasSomethingBelow(element);
  }
  function growing(element) {
    const style = getComputedStyle(element);
    const parent = getComputedStyle(element.parentElement);
    return {
      ...parent.display.includes("flex") && parent.flexDirection.includes("column") && { "flex-basis": "auto", "flex-shrink": "0" },
      ...style.display.includes("grid") && { "grid-template-rows": style.gridTemplateRows.replace(/(?<!\S)([\d.]+px)(?!\S)/g, "minmax($1, auto)") }
    };
  }
  var isBlankSurface = (element) => paints(getComputedStyle(element)) && !element.querySelector(PICTURES) && (element.textContent ?? "").trim().length < 20;
  var holdsLargePicture = (element) => [element, ...element.querySelectorAll(PICTURES)].some((part) => part.matches(PICTURES) && part.clientHeight >= 100);
  var overflowsBy = (element, by) => element.scrollHeight > element.clientHeight + by;
  function watchTheRest(grown) {
    const heightOf = (element) => element.getBoundingClientRect().height;
    const rest = [...document.body.querySelectorAll("*")].filter((element) => !grown.has(element)).map((element) => ({ element, height: heightOf(element), fitted: !overflowsBy(element, 40) }));
    return () => rest.some(({ element, height, fitted }) => {
      const gain = heightOf(element) - height;
      if (Math.abs(gain) <= 1) return false;
      if (gain > 1 && element.parentElement && grown.has(element.parentElement)) return fitted && holdsLargePicture(element);
      return isBlankSurface(element) || element.matches(PICTURES) && height >= 100 || gain < -1 && overflowsBy(element, 1);
    });
  }
  function growMainScrollers(mains, changes, windowHeight, panels) {
    const cut = [...mains].filter(isCut);
    for (const main of cut) mains.delete(main);
    const chains = cut.map((main) => [main, ...ancestors(main)]).filter((chain) => chain.every(canGrow));
    if (chains.length === 0) return;
    const inside = chains.flatMap(([main]) => [main, ...main.querySelectorAll("*")]);
    if (inside.some((box) => holdsBack(box) && overflowsBy(box, windowHeight) && drawsOnlyRowsInView(box, windowHeight))) return mains.clear();
    const grown = new Set(chains.flat());
    const heights = new Map([...grown].map((element) => [element, getComputedStyle(element).height]));
    panels.watch(grown);
    const isSpoiled = watchTheRest(grown);
    const steps = new Changes();
    for (const element of grown) {
      const { scrollTop } = element;
      steps.add(() => element.scrollTo({ top: scrollTop, behavior: "instant" }));
    }
    for (const chain of chains) {
      let holdsPlaced = false;
      for (const element of chain) {
        const style = getComputedStyle(element);
        const placed = isPlaced(style);
        steps.force(element, {
          height: "auto",
          "min-height": heights.get(element),
          "max-height": "none",
          "aspect-ratio": "auto",
          // A placed box does not stretch those around it, which must not cut it off either.
          ...holdsPlaced && { "overflow-x": "visible", "overflow-y": "visible" },
          ...placed && { position: "absolute", top: style.top, bottom: "auto" },
          ...growing(element)
        });
        holdsPlaced ||= placed;
      }
    }
    if (isSpoiled()) {
      mains.clear();
      steps.undo();
    } else changes.absorb(steps);
  }

  // packages/server-sdk/src/frame/client/print/decks.ts
  var SLIDE_SHARE = 0.75;
  function isMainPart(box, pageText) {
    const root = document.documentElement;
    if (box.clientWidth < root.clientWidth * SLIDE_SHARE) return false;
    const longest = Math.max(...[root, ...ancestors(box)].map((at) => at.scrollHeight));
    const own = box.innerText.length;
    return box.clientHeight >= longest * SLIDE_SHARE || own * 2 >= pageText || pageText - own < 200;
  }
  function snappingSlides(box, windowHeight, pageText) {
    if (box.childElementCount < 2) return [];
    const { overflowX, overflowY, scrollSnapType } = getComputedStyle(box);
    if (!scrollSnapType || scrollSnapType === "none") return [];
    const directions = [];
    if (scrolls(overflowX) && box.scrollWidth > box.clientWidth) directions.push("across");
    if (scrolls(overflowY) && box.scrollHeight > box.clientHeight) directions.push("down");
    if (directions.length === 0 || box.clientHeight < Math.min(windowHeight, box.clientWidth) / 2) return [];
    if (box.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) return [];
    const slides = childrenOf(box).filter((child) => child instanceof HTMLElement && child.offsetWidth > 0 && !isPlaced(getComputedStyle(child)));
    const [first] = slides;
    if (!first || slides.length < 2) return [];
    const fills = {
      across: (slide) => slide.offsetWidth >= box.clientWidth * SLIDE_SHARE && Math.abs(slide.offsetTop - first.offsetTop) <= 1,
      down: (slide) => slide.offsetHeight >= box.clientHeight * SLIDE_SHARE && Math.abs(slide.offsetLeft - first.offsetLeft) <= 1
    };
    return directions.some((direction) => slides.every(fills[direction])) && isMainPart(box, pageText) ? slides : [];
  }
  function roomFor(deck) {
    const styles = [deck, ...ancestors(deck)].map((element) => getComputedStyle(element));
    if (styles.some(({ contain }) => /paint|strict|content/.test(contain))) return null;
    if (!styles.some((style) => isPlaced(style) || hasSizeOfItsOwn(style))) return "grown";
    const end = deck.getBoundingClientRect().bottom + 1;
    const isBelow = (element) => !deck.contains(element) && !element.contains(deck) && element.getClientRects().length > 0 && element.getBoundingClientRect().bottom > end;
    return [...document.body.querySelectorAll("*")].some(isBelow) ? null : "pinned";
  }
  var reachesOut = ({ minWidth, overflowX }) => ({
    "overflow-x": "visible",
    "overflow-y": "visible",
    // A flex item that scrolled could be narrower than its content.
    ...minWidth === "auto" && overflowX !== "visible" && { "min-width": "0px" }
  });
  var keptInside = (alignment) => {
    const [word] = /(?:center|end|flex-end|self-end)$/.exec(alignment) ?? [];
    return word && !alignment.startsWith("safe") ? `safe ${word}` : alignment;
  };
  var byContent = (tracks) => tracks.replace(/\S+px(?!\S)/g, "auto");
  function openPinned(deck, changes, windowHeight) {
    const chain = [deck, ...ancestors(deck)].map((element) => {
      const style = getComputedStyle(element);
      return { element, height: style.height, isFixed: style.position === "fixed", cuts: style.overflowY !== "visible", open: reachesOut(style) };
    });
    for (const { element, height, isFixed, cuts, open } of chain) {
      if (isFixed) changes.force(element, { position: "absolute" });
      if (element === deck || isFixed || cuts) changes.force(element, { ...open, height, "min-height": "0px", "flex-basis": "auto" });
    }
    const isStatic = /^(?:static)?$/.test(getComputedStyle(document.body).position);
    changes.force(document.body, { ...isStatic && { position: "relative" }, "min-height": `${windowHeight}px` });
  }
  var ONE_BELOW_THE_OTHER = {
    "grid-auto-flow": "row",
    "grid-template": "none / 100%",
    "justify-items": "safe center",
    "align-items": "stretch",
    "align-content": "start",
    "grid-auto-rows": "auto",
    "row-gap": "0px",
    display: "grid"
  };
  function openGrown(deck, changes) {
    const chain = [deck, ...ancestors(deck)];
    const plans = chain.map((element) => {
      const style = getComputedStyle(element);
      const plan = { ...reachesOut(style), height: "auto", "max-height": "none", "aspect-ratio": "auto" };
      if (element === deck) plan.width = style.width;
      const around2 = element === document.body ? null : getComputedStyle(element.parentElement);
      if (around2 && laysOutChildren(around2)) {
        if (around2.display.includes("flex") && around2.flexDirection.includes("column")) Object.assign(plan, { "flex-basis": "auto", "flex-shrink": "0" });
        else {
          const alignment = mentions(style.alignSelf, "auto", "normal", "stretch") ? around2.alignItems : style.alignSelf;
          plan["align-self"] = /center|end/.test(alignment) ? keptInside(alignment) : "start";
        }
      }
      if (element !== deck) {
        Object.assign(plan, { "justify-content": keptInside(style.justifyContent), "align-content": keptInside(style.alignContent) });
        const isRow = style.display.includes("flex") && !style.flexDirection.includes("column");
        if (style.display.includes("grid")) Object.assign(plan, { "grid-template-rows": byContent(style.gridTemplateRows), "grid-auto-rows": byContent(style.gridAutoRows) });
        if ((isRow || style.display.includes("grid")) && /center|end/.test(style.alignItems)) plan["align-items"] = "start";
      }
      return { element, plan };
    });
    for (const { element, plan } of plans) changes.force(element, plan);
  }
  var BACKGROUND = ["color", "image", "size", "repeat", "position-x", "position-y"].map((part) => `background-${part}`);
  function takeGroundAlong(deck, slides, changes) {
    const ground = [deck, ...ancestors(deck)].map((element) => getComputedStyle(element)).find(paints);
    if (!ground) return;
    for (const slide of slides) {
      if (paints(getComputedStyle(slide))) continue;
      onColorScheme(changes, () => changes.force(slide, Object.fromEntries(BACKGROUND.map((name) => [name, ground.getPropertyValue(name)]))));
    }
  }
  function layOutDecks(changes, windowHeight, pageText, slides) {
    for (const deck of bodyElements()) {
      const own = snappingSlides(deck, windowHeight, pageText);
      const room = own.length > 0 ? roomFor(deck) : null;
      if (!room) continue;
      const sizes = own.map((slide) => {
        const { width, height } = getComputedStyle(slide);
        return { width, height };
      });
      const pictures = [...deck.querySelectorAll(PICTURES)].map((picture) => ({ picture, height: picture.clientHeight }));
      if (room === "pinned") openPinned(deck, changes, windowHeight);
      else openGrown(deck, changes);
      changes.force(deck, ONE_BELOW_THE_OTHER);
      for (const { picture, height } of pictures) if (height > 0) changes.force(picture, { "max-height": `${height}px` });
      own.forEach((slide, index) => {
        slides.add(slide);
        const { width, height } = sizes[index];
        changes.force(slide, { width, height: "auto", "min-height": height, "transition-property": "none", ...index > 0 && { "break-before": "page" } });
      });
      if (room === "pinned") takeGroundAlong(deck, own, changes);
    }
  }

  // packages/server-sdk/src/frame/client/print/list-growth.ts
  var LARGE_PX = 100;
  var ICON_PX = 40;
  function isWithinReach(element) {
    if (!isSeen(element)) return false;
    const around2 = clippers(element).map((box) => ({ box, rect: box.getBoundingClientRect(), style: getComputedStyle(box) }));
    const goesSideways = ({ box, style }) => scrolls(style.overflowX) && box.scrollWidth > box.clientWidth;
    const own = element.getBoundingClientRect();
    const edges = { top: own.top, bottom: own.bottom, left: Math.max(0, own.left), right: around2.some(goesSideways) ? Infinity : innerWidth };
    edges.right = Math.min(edges.right, own.right);
    for (const each of around2) {
      if (cutsOff(each.style.overflowY)) {
        edges.top = Math.max(edges.top, each.rect.top);
        edges.bottom = Math.min(edges.bottom, each.rect.bottom);
      }
      if (goesSideways(each)) continue;
      edges.left = Math.max(edges.left, each.rect.left);
      edges.right = Math.min(edges.right, each.rect.right);
    }
    return edges.bottom > edges.top && edges.right > edges.left;
  }
  var isCutShort = (list) => {
    const { bottom } = list.getBoundingClientRect();
    return holdsBack(list) || clippers(list).some((box) => box.getBoundingClientRect().bottom + 1 < bottom);
  };
  var findLists = () => bodyElements().filter((element) => {
    const { overflowY, scrollSnapType } = getComputedStyle(element);
    if (element === document.body || !scrolls(overflowY) || /^(?:y|block|both)/.test(scrollSnapType)) return false;
    if (!element.firstChild || element.matches("textarea, select") || element.closest("svg")) return false;
    const isInWindow = clippers(element).every((box) => !cutsOff(getComputedStyle(box).overflowY) || box.scrollHeight <= box.clientHeight * 1.25);
    return isInWindow && isWithinReach(element);
  });
  var CALENDAR_ROWS = 7;
  function hasPlaceInCalendar(element) {
    const { gridRowStart, gridRowEnd } = getComputedStyle(element);
    if (!/^\d+$/.test(gridRowStart) || !/^(?:span )?\d+$/.test(gridRowEnd)) return false;
    const count = /* @__PURE__ */ new Map();
    for (const row of getComputedStyle(element.parentElement).gridTemplateRows.split(" ")) count.set(row, (count.get(row) ?? 0) + 1);
    return Math.max(...count.values()) >= CALENDAR_ROWS;
  }
  function canGrowInFlow(element) {
    const style = getComputedStyle(element);
    if (!styleOf(element) || isPlaced(style) || isMoved(style)) return false;
    return !mentions(style.contain, "paint", "strict", "content") && style.containerType !== "size" && !hasPlaceInCalendar(element);
  }
  function fillsColumns(element) {
    const { flexDirection, flexWrap, columnCount, columnWidth } = getComputedStyle(element);
    return flexDirection === "column" && flexWrap === "wrap" || /\d/.test(columnCount + columnWidth);
  }
  var isInColumn = (element) => "flex-basis" in growing(element);
  function endsBeforeItsRow(element) {
    const row = element.parentElement;
    const { display, alignItems, paddingTop, paddingBottom } = getComputedStyle(row);
    const { alignSelf } = getComputedStyle(element);
    if (!display.includes("flex") || isInColumn(element) || !mentions(alignSelf === "auto" ? alignItems : alignSelf, "normal", "stretch")) return false;
    return element.offsetHeight < row.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) - 1;
  }
  function textInFlow(element) {
    const parts = [...element.childNodes].map((node) => {
      if (node instanceof Text) return node.data;
      if (!(node instanceof Element) || node.matches(PICTURES)) return "";
      const style = getComputedStyle(node);
      const isNote = isPlaced(style) && (!isSeen(node) || !scrolls(style.overflowY) && (node.textContent ?? "").replace(/\s+/g, " ").length < 200);
      return style.display === "none" || isNote ? "" : textInFlow(node);
    });
    return parts.join("").replace(/\s+/g, " ");
  }
  function isBackgroundPicture(element) {
    const style = getComputedStyle(element);
    return style.backgroundImage.includes("url(") && !isPlaced(style) && (element.textContent ?? "").trim().length < 200;
  }
  var isAbsolute = (element) => getComputedStyle(element).position === "absolute";
  function containingBlock(element) {
    return ancestors(element).find((box) => getComputedStyle(box).position !== "static") ?? document.body;
  }
  function standOf(element) {
    const { top, bottom, left, height } = element.getBoundingClientRect();
    return { element, top, bottom, left, height, heightValue: getComputedStyle(element).height, excess: element.scrollHeight - element.clientHeight };
  }
  var Trial = class {
    #chains;
    #growing = /* @__PURE__ */ new Set();
    /** Scrollers that draw only the rows in view, and would draw none or all of them at another height. */
    #windowed;
    #longest;
    #stands;
    #standBy;
    #pageStarts;
    #placed;
    /** Painted parts that hold hardly any text, and may stretch all the same. */
    #mayStretch = /* @__PURE__ */ new Set();
    constructor(chains, windowed, longest) {
      this.#chains = chains;
      this.#windowed = windowed;
      this.#longest = longest;
      this.#stands = bodyElements().map(standOf);
      this.#standBy = new Map(this.#stands.map((stand) => [stand.element, stand]));
      this.#pageStarts = this.#stands.map(({ element }) => element).filter((element) => getComputedStyle(element).breakBefore === "page");
      this.#placed = this.#stands.filter(({ element }) => isAbsolute(element) && isSeen(element));
    }
    run(changes) {
      while (this.#chains.length > 0) {
        this.#growing = new Set(this.#chains.flat());
        const attempt = new Changes();
        const held = /* @__PURE__ */ new Set();
        grow(this.#chains, attempt);
        const uncovered = new Set(this.#chains.filter((chain) => this.#uncoversSomething(chain)));
        const pictures = this.#stands.filter((stand) => this.#isPictureBesideList(stand));
        const refilled = [...this.#growing].filter((element) => this.#hasOtherColumns(element));
        const spoiled = this.#stands.filter((stand) => this.#isSpoiled(stand));
        for (const branch of new Set(spoiled.map(({ element }) => this.#branchOf(element)))) {
          held.add(branch);
          attempt.force(branch, { height: this.#standBy.get(branch).heightValue, ...isInColumn(branch) && { "flex-basis": "auto", "flex-grow": "0", "flex-shrink": "0" } });
        }
        const beyondHelp = [...pictures, ...spoiled.filter(({ element }) => this.#isBeyondHelp(element)), ...this.#stands.filter((stand) => this.#isSpoiled(stand))];
        const stopping = /* @__PURE__ */ new Set([...refilled, ...beyondHelp.map(({ element }) => this.#branchOf(element).parentElement)]);
        const isTooLong = pageHeight() > this.#longest;
        const passes = (chain) => !isTooLong && !uncovered.has(chain) && !isCutShort(chain[0]) && !chain.some((element) => stopping.has(element));
        const passing = this.#chains.filter(passes);
        if (passing.length === this.#chains.length) {
          changes.absorb(attempt);
          for (const element of this.#chains.flat()) held.add(element);
          return { lists: new Set(this.#chains.map(([list]) => list)), held };
        }
        const failing = this.#chains.filter((chain) => !passing.includes(chain));
        const isBesideFailing = (branch) => failing.some((chain) => chain.some((element) => element === branch.parentElement));
        const bare = spoiled.filter(({ element }) => !isBlankSurface(element) && this.#isBare(element)).map(({ element }) => this.#branchOf(element)).filter((branch) => !this.#mayStretch.has(branch) && isBesideFailing(branch));
        attempt.undo();
        if (bare.length > 0) {
          const inLists = bare.filter((branch) => failing.some(([list]) => list.contains(branch)));
          for (const branch of inLists.length > 0 ? inLists : bare) this.#mayStretch.add(branch);
          continue;
        }
        this.#chains = passing;
        for (const branch of [...this.#mayStretch]) if (isBesideFailing(branch)) this.#mayStretch.delete(branch);
      }
      return null;
    }
    /** The element, or what it is in, that stands directly in something that grows. */
    #branchOf(element) {
      let branch = element;
      while (branch.parentElement && !this.#growing.has(branch.parentElement)) branch = branch.parentElement;
      return branch;
    }
    /** Painted, with next to nothing on it that takes room. */
    #isBare(element) {
      if (!paints(getComputedStyle(element))) return false;
      const pictures = [...element.querySelectorAll(PICTURES)];
      const [only] = pictures;
      const isIcon = pictures.length === 1 && this.#standBy.get(only).height <= ICON_PX;
      return (pictures.length === 0 || isIcon) && textInFlow(element).trim().length < 20;
    }
    /** Has another height now, and looks wrong with it. */
    #isSpoiled({ element, height: before, excess }) {
      if (this.#growing.has(element)) return false;
      const { height } = element.getBoundingClientRect();
      const gain = height - before;
      if (Math.abs(gain) <= 1) return false;
      const isSlight = height > 0 && Math.abs(gain) <= Math.max(ICON_PX, before / 8);
      if (isSlight && this.#chains.some(([list]) => list.contains(element))) return false;
      if (this.#windowed.has(element)) return element.clientHeight >= element.scrollHeight;
      if (before >= LARGE_PX && isBackgroundPicture(element)) return true;
      if (gain > 1 && element.parentElement && this.#growing.has(element.parentElement)) return excess <= 40 && holdsLargePicture(element);
      if (element.matches(PICTURES) && before >= LARGE_PX) return true;
      if (gain < -1 && element.scrollHeight > element.clientHeight + 1) return true;
      const branch = this.#branchOf(element);
      return !isAbsolute(branch) && (isBlankSurface(element) || !this.#mayStretch.has(branch) && this.#isBare(element));
    }
    /** To give it back its height does not help. */
    #isBeyondHelp(element) {
      const branch = this.#branchOf(element);
      return this.#windowed.has(element) || isAbsolute(branch) || this.#pageStarts.some((start) => branch.contains(start));
    }
    /** A picture that fills what grows, beside a list: it would be drawn at another size. */
    #isPictureBesideList({ element, height }) {
      if (!element.matches(PICTURES) || height < LARGE_PX || this.#growing.has(element) || !isSeen(element)) return false;
      const branch = this.#branchOf(element);
      const box = branch.parentElement;
      if (this.#chains.some(([list]) => list === box) || height < this.#standBy.get(box).height * 0.75) return false;
      const { position } = getComputedStyle(branch);
      return position === "absolute" || position !== "fixed" && branch === element && element.matches("canvas, svg");
    }
    #hasOtherColumns(element) {
      return fillsColumns(element) && this.#stands.some((stand) => stand.element.parentElement === element && Math.abs(stand.element.getBoundingClientRect().left - stand.left) > 1);
    }
    /** Something placed over the end of what grows, like a bar with buttons or a shade, no longer reaches as far past it. */
    #uncoversSomething(chain) {
      return this.#placed.some(({ element, top, bottom }) => {
        const block = containingBlock(element);
        const covered = chain[chain.findIndex((box) => box !== element && box.contains(element)) - 1];
        if (!covered || !chain.includes(block)) return false;
        const isLimited = getComputedStyle(block).overflowY !== "visible";
        const endOf2 = (part, around2) => isLimited ? Math.min(part.bottom, around2.bottom) : part.bottom;
        const [before, now] = [this.#standBy.get(covered), covered.getBoundingClientRect()];
        const past = bottom - endOf2(before, this.#standBy.get(block));
        if (past < -1) return false;
        const rect = element.getBoundingClientRect();
        const isDecoration = !element.matches(PICTURES) && !(element.textContent ?? "").trim();
        if (isDecoration && (top > before.top + 1 || rect.width < now.width - 1)) return false;
        const isOver = rect.left < now.right - 1 && rect.right > now.left + 1;
        return isOver && rect.bottom - endOf2(now, block.getBoundingClientRect()) < past - 1;
      });
    }
  };
  function grow(chains, changes) {
    const styles = /* @__PURE__ */ new Map();
    for (const element of new Set(chains.flat())) {
      const { height, width, aspectRatio, contain } = getComputedStyle(element);
      const { scrollTop } = element;
      changes.add(() => element.scrollTo({ top: scrollTop, behavior: "instant" }));
      const rest = contain.split(/\s+/).filter((word) => word !== "size");
      styles.set(element, {
        height: "auto",
        "min-height": height,
        "max-height": "none",
        "aspect-ratio": "auto",
        .../\d/.test(aspectRatio) && { width },
        ...endsBeforeItsRow(element) && { "align-self": "start" },
        ...contain.split(/\s+/).includes("size") && { contain: rest.join(" ") || "none" },
        ...growing(element)
      });
    }
    for (const [element, own] of styles) changes.force(element, own);
  }
  function growLists(lists, limits, panels, changes, whole) {
    const cutShort = lists.filter((list) => isWithinReach(list) && isCutShort(list));
    if (cutShort.length === 0) return null;
    const elements = bodyElements();
    for (const element of elements) {
      const { transitionDuration, transitionDelay } = getComputedStyle(element);
      if (/[1-9]/.test(transitionDuration + transitionDelay)) whole.force(element, { "transition-duration": "0s", "transition-delay": "0s" });
    }
    const { windowHeight, longest } = limits;
    const windowed = new Set(
      elements.filter((element) => element.scrollHeight > element.clientHeight + windowHeight && getComputedStyle(element).overflowY !== "visible" && drawsOnlyRowsInView(element, windowHeight))
    );
    const chains = cutShort.filter((list) => ![...windowed].some((element) => list.contains(element))).map((list) => [list, ...ancestors(list)]).filter((chain) => chain.every((element) => canGrowInFlow(element) && !windowed.has(element)));
    if (chains.length === 0) return null;
    const letGo = panels.watch(new Set(chains.flat()));
    const grown = new Trial(chains, windowed, longest).run(changes);
    if (grown) changes.add(letGo);
    else letGo();
    return grown;
  }

  // packages/server-sdk/src/frame/client/print/lists.ts
  var MOST_REFILLS = 3;
  var MOST_ROUNDS = 4;
  var LEAST_DRAWING_PX = 100;
  function drawingsHeight(root = document) {
    const heights = [...root.querySelectorAll("canvas, svg")].map((drawing) => drawing.getBoundingClientRect().height);
    return heights.filter((height) => height >= LEAST_DRAWING_PX).reduce((sum, height) => sum + height, 0);
  }
  function contentHeight(list) {
    const range = document.createRange();
    range.selectNodeContents(list);
    return range.getBoundingClientRect().height;
  }
  var OpenLists = class {
    #grown = { lists: /* @__PURE__ */ new Set(), held: /* @__PURE__ */ new Set() };
    /** What closing the lists takes back. */
    #changes = new Changes();
    #heights = new Changes();
    #whole;
    #panels;
    #Observer;
    #observer;
    #refills = 0;
    #rounds = 0;
    #drawnHeight = 0;
    /** `whole`: what holds until the print is over. `Observer`: the browser's own, which the page may have replaced. */
    constructor(whole, panels, Observer) {
      this.#whole = whole;
      this.#panels = panels;
      this.#Observer = Observer;
    }
    get grown() {
      return this.#grown.lists;
    }
    /** Whether the element has a height that was set for the print. */
    isHeld(element) {
      return this.#grown.held.has(element);
    }
    /** Lets the lists grow, as long as that does not make the page longer than `longest`. */
    grow(lists, windowHeight, longest) {
      if (this.#hasLargerDrawings) this.#refills = MOST_REFILLS;
      if (this.#refills >= MOST_REFILLS) return;
      if (this.#rounds === 0) this.#drawnHeight = drawingsHeight();
      const grown = growLists(lists, { windowHeight, longest }, this.#panels, this.#changes, this.#whole);
      if (!grown) return;
      this.#grown = grown;
      this.#rounds += 1;
    }
    /** Closes the lists should the page load more into them again and again. */
    watchRefills() {
      if (this.grown.size === 0) return;
      const restHeight = () => [...this.grown].reduce((rest, list) => rest - contentHeight(list) + drawingsHeight(list), pageHeight());
      let height = restHeight();
      const observer = new this.#Observer(() => {
        const before = height;
        height = restHeight();
        if (height > before + 1) this.#refills += 1;
        if (this.#refills < MOST_REFILLS) return;
        observer.disconnect();
        setTimeout(() => this.close());
      });
      observer.observe(document.body);
      this.#observer = observer;
      this.#changes.add(() => observer.disconnect());
    }
    stopWatching() {
      this.#observer?.disconnect();
    }
    get #hasLargerDrawings() {
      return this.#rounds > 0 && drawingsHeight() > this.#drawnHeight + 1;
    }
    /** Charts are still to be drawn at the size they have now: the page is laid out once more after that. */
    get isChartDue() {
      return this.grown.size > 0 ? this.#drawnHeight > 0 && this.#rounds < MOST_ROUNDS : this.#hasLargerDrawings;
    }
    /** Lets nothing that was opened get higher than it is now by more than `spare`. */
    holdHeights(spare) {
      const boxes = [...this.#panels.any ? this.#grown.lists : this.#grown.held].filter((box) => box !== document.body);
      const heights = boxes.map((box) => getComputedStyle(box).height);
      boxes.forEach((box, index) => this.#heights.force(box, { "max-height": `calc(${heights[index]} + ${spare}px)` }));
      this.#changes.add(() => this.#heights.undo());
    }
    close() {
      this.#changes.undo();
      this.#grown = { lists: /* @__PURE__ */ new Set(), held: /* @__PURE__ */ new Set() };
    }
    /** For the next print. */
    reset() {
      this.close();
      this.#refills = 0;
      this.#rounds = 0;
    }
  };

  // packages/server-sdk/src/frame/client/print/motion.ts
  var planStyles = (plan, element, styles) => void plan.set(element, { ...plan.get(element), ...styles });
  function transitionsOf(element) {
    const running = element.getAnimations?.().filter((animation) => animation instanceof CSSTransition) ?? [];
    return running.map(({ transitionProperty }) => transitionProperty).join() || "none";
  }
  function withoutTransitions(elements, change) {
    const kept = [...elements].flatMap((element) => {
      const style = styleOf(element);
      return style && !style.transition.includes("var(") ? [{ style, running: transitionsOf(element) }] : [];
    });
    const written2 = kept.map(({ style, running }) => {
      const [value, priority] = [style.getPropertyValue("transition-property"), style.getPropertyPriority("transition-property")];
      style.setProperty("transition-property", running, "important");
      return () => style.setProperty("transition-property", value, priority);
    });
    change();
    void document.body.offsetHeight;
    for (const putBack of written2) putBack();
  }
  function applyPlan(plan, changes, afterwards) {
    const steps = new Changes();
    withoutTransitions(plan.keys(), () => {
      for (const [element, styles] of plan) steps.forceForNow(element, styles);
      afterwards?.(steps);
    });
    changes.add(() => withoutTransitions(plan.keys(), () => steps.undo()));
  }
  var LONGEST_ENTRANCE_MS = 5e3;
  var UNSEEN_OPACITY = 0.03;
  var isAtScrollPlace = ({ timeline }) => timeline?.constructor.name === "ViewTimeline";
  var cssName = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  var isTall = (element) => element.clientHeight > innerHeight / 4 || [element, ...element.querySelectorAll("*")].some((part) => scrolls(getComputedStyle(part).overflowY));
  function endOf(animation) {
    const { effect, playState } = animation;
    if (!(animation instanceof CSSAnimation) || !(effect instanceof KeyframeEffect) || !effect.target || effect.pseudoElement) return null;
    const { target } = effect;
    const { direction, iterations, endTime } = effect.getComputedTiming();
    const runsOnce = direction === "normal" && iterations === 1;
    const byScrolling = isAtScrollPlace(animation);
    const isReached = playState === "finished" && !byScrolling;
    if (!byScrolling) {
      const lasts = Number(endTime);
      if (animation.timeline !== document.timeline || !(lasts > 0 && lasts <= LONGEST_ENTRANCE_MS)) return null;
      if (!isReached && !(playState === "running" && runsOnce)) return null;
      if (isReached && !isWebKit()) return null;
    }
    const frames = effect.getKeyframes();
    const last = byScrolling ? frames.findLast(({ opacity: opacity2 }) => Number(opacity2) > 0.5) : frames.at(-1);
    const opacity = last?.opacity === void 0 ? null : Number(last.opacity);
    if (playState === "running" && (opacity ?? 1) < UNSEEN_OPACITY) return null;
    const now = getComputedStyle(target).opacity;
    const holdsOpacity = !!styleOf(target)?.getPropertyPriority("opacity");
    if (isReached && !(holdsOpacity ? (opacity ?? 1) > UNSEEN_OPACITY : opacity === null || opacity === Number(now))) return null;
    const styles = {};
    for (const [name, value] of Object.entries(last ?? {})) {
      const property = cssName(name);
      if (property === "opacity" && holdsOpacity) continue;
      if (/^(?:max-)?height$/.test(property) && isTall(target)) continue;
      if (!isReached && isColor(property)) continue;
      if ((runsOnce || byScrolling) && CSS.supports(property, String(value))) styles[property] = String(value);
      else if (property === "opacity") styles.opacity = now;
    }
    return { element: target, styles, isReached };
  }
  var isColor = (property) => mentions(property, "color", "background", "shadow") || ["fill", "stroke"].some((name) => property.endsWith(name));
  function isTurnedAway(element) {
    let turned = new DOMMatrix();
    for (let at = element; at; at = at.parentElement) {
      const { display, transform, rotate, scale, transformStyle } = getComputedStyle(at);
      if (display === "contents") continue;
      if (at !== element && transformStyle !== "preserve-3d") break;
      if ([rotate, scale].some((value) => value && value !== "none")) return false;
      if (transform !== "none") turned = new DOMMatrix(transform).multiply(turned);
    }
    return turned.m33 < 0;
  }
  function settleAnimations(withBack, changes) {
    const ends = (document.getAnimations?.() ?? []).flatMap((animation) => endOf(animation) ?? []);
    const reached = ends.filter(({ isReached }) => isReached).flatMap(({ element, styles }) => Object.keys(styles).map((name) => ({ element, name, value: getComputedStyle(element).getPropertyValue(name) })));
    const plan = /* @__PURE__ */ new Map();
    for (const { element, styles } of ends) planStyles(plan, element, styles);
    for (const element of withBack) if (isTurnedAway(element)) planStyles(plan, element, { visibility: "hidden" });
    const NO_MOVE = "matrix(1, 0, 0, 1, 0, 0)";
    applyPlan(plan, changes, (steps) => {
      for (const { element, name, value } of reached) {
        const now = getComputedStyle(element).getPropertyValue(name);
        if (now !== value && !(now === "none" && value === NO_MOVE)) steps.forceForNow(element, { [name]: value });
      }
    });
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
  function readShadowRules(height, changes) {
    const roots = shadowRoots();
    const scrollsInside = roots.flatMap((root) => [...root.querySelectorAll("*"), ...root.host.querySelectorAll("*")]).some((element) => !element.matches("textarea, select") && scrolls(getComputedStyle(element).overflowY));
    if (scrollsInside) changes.undo();
    else for (const root of roots) readRules(root, { height }, changes);
  }
  function* pageRules(sources = sheetsOf(document), onlyPrint = false) {
    for (const source of sources) {
      const query = mediaOf(source)?.mediaText ?? "";
      if (query === "not all") continue;
      const inPrint = onlyPrint || query.includes("print") && !mentions(query, "screen", "not print");
      if (source instanceof CSSRule) yield { rule: source, onlyPrint: inPrint };
      yield* pageRules(rulesIn(source), inPrint);
    }
  }
  var VARIABLE = /--[\w-]+/g;
  function printColorsText() {
    const madeOf = /* @__PURE__ */ new Map();
    const styles = [...pageRules()].map(({ rule }) => styleOf(rule));
    for (const element of document.querySelectorAll("[style*=var]")) styles.push(styleOf(element));
    for (const style of styles)
      for (const name of style ?? []) {
        if (name !== "color" && !name.startsWith("--")) continue;
        const variables = madeOf.get(name) ?? /* @__PURE__ */ new Set();
        for (const variable of style.getPropertyValue(name).match(VARIABLE) ?? []) variables.add(variable);
        madeOf.set(name, variables);
      }
    const colorsText = /* @__PURE__ */ new Set(["color"]);
    for (const name of colorsText) for (const variable of madeOf.get(name) ?? []) colorsText.add(variable);
    for (const { rule, onlyPrint } of pageRules()) if (onlyPrint && Array.from(styleOf(rule) ?? []).some((name) => colorsText.has(name))) return true;
    return false;
  }
  var NAMED_SHEETS = {
    letter: "8.5in 11in",
    legal: "8.5in 14in",
    ledger: "11in 17in",
    a3: "297mm 420mm",
    a4: "210mm 297mm",
    a5: "148mm 210mm",
    b4: "250mm 353mm",
    b5: "176mm 250mm"
  };
  var PER_INCH = /* @__PURE__ */ new Map([["in", 1], ["cm", 2.54], ["mm", 25.4], ["pt", 72], ["px", 96]]);
  function lengthInPixels(word) {
    const amount = parseFloat(word);
    const perInch = PER_INCH.get(word.slice(-2));
    return perInch && amount > 0 ? amount * 96 / perInch : null;
  }
  function paperWish() {
    const wish = { size: null, landscape: false, marginless: false };
    for (const { rule } of pageRules()) {
      if (!(rule instanceof CSSPageRule)) continue;
      const size = rule.style.getPropertyValue("size").toLowerCase();
      const words2 = size.split(/\s+/);
      const isLandscape = words2.includes("landscape");
      const name = words2.find((word) => word in NAMED_SHEETS);
      const [width = 0, height = width] = (name ? NAMED_SHEETS[name].split(" ") : words2).map(lengthInPixels).filter((length) => length !== null);
      wish.landscape ||= isLandscape || width > height;
      if (rule.selectorText) continue;
      if (width > 0 && height > 0) wish.size = isLandscape && name ? [height, width] : [width, height];
      wish.marginless ||= /^0[a-z]*$/.test(rule.style.margin);
    }
    return wish;
  }

  // packages/server-sdk/src/frame/client/print/page-width.ts
  var widthOf = (element) => element.getBoundingClientRect().width;
  var clipperAcross = (element) => ancestors(element).find((at) => getComputedStyle(at).overflowX !== "visible") ?? null;
  var total = (cut) => [...cut.values()].reduce((sum, count) => sum + count, 0);
  function textCutAcross(elements, anywhere) {
    const cut = /* @__PURE__ */ new Map();
    for (const element of elements) {
      if (!hasOwnText(element) || element.closest("table")) continue;
      const { left, right } = element.getBoundingClientRect();
      if (!anywhere && (right < 0 || left > innerWidth)) continue;
      const clipper = clipperAcross(element);
      const box = clipper && clipper !== document.body ? clipper.getBoundingClientRect() : { left: 0, right: innerWidth };
      const [from, to] = [Math.max(0, box.left), Math.min(innerWidth, box.right)];
      const isCutLeft = left < from - 1 && (anywhere || from < 1);
      const isCutRight = right > to + 1 && (anywhere || to > innerWidth - 1);
      if (!isCutLeft && !isCutRight) continue;
      if (ancestors(element).some((at) => at !== document.body && scrolls(getComputedStyle(at).overflowX) && at.getBoundingClientRect().right <= innerWidth + 1)) continue;
      cut.set(clipper, (cut.get(clipper) ?? 0) + 1);
    }
    return cut;
  }
  var countCutBelow = (elements) => elements.filter((element) => {
    if (!hasOwnText(element) && !element.matches("img, svg, canvas, video")) return false;
    const { bottom } = element.getBoundingClientRect();
    return ancestors(element).some((at) => cutsOff(getComputedStyle(at).overflowY) && bottom > at.getBoundingClientRect().bottom + 4);
  }).length;
  function rootHeight() {
    const root = document.documentElement;
    const probe = document.createElement("i");
    probe.style.cssText = "display:block;height:100%";
    const { height } = root.getBoundingClientRect();
    root.append(probe);
    const isSet = probe.offsetHeight > 0 && Math.abs(height - innerHeight) > 2;
    probe.remove();
    return isSet ? height : null;
  }
  function fitPageWidth(changes, paperHeight, enlargesText, readRules2) {
    const { size } = paperWish();
    if (!size || size[0] <= innerWidth + 1 || enlargesText || isWebKit() && size[1] > size[0]) return;
    const [width, height] = size;
    const asOnPaper = new Changes();
    readRules2(asOnPaper);
    const elements = bodyElements().slice(1).filter(isSeen);
    const cut = textCutAcross(elements, false);
    if (cut.size > 0 || elements.some((element) => Math.abs(widthOf(element) - width) < 3)) {
      const zoom = Math.min(innerWidth / width, height < 2 * width ? paperHeight / height : 1);
      const wide = elements.filter((element) => Math.abs(widthOf(element) - innerWidth) < 2 && ancestors(element).every((at) => widthOf(at) <= innerWidth + 2));
      const cutBelow = countCutBelow(elements);
      const ownHeight = rootHeight();
      const steps = new Changes();
      steps.force(document.documentElement, { width: "auto", "min-width": "0", ...ownHeight !== null && { height: `${ownHeight * zoom}px`, "min-height": "0" } });
      steps.force(document.body, { zoom: String(zoom), width: `${width}px`, "box-sizing": "border-box", "margin-inline": "auto" });
      const { left, right } = document.body.getBoundingClientRect();
      const cutNow = textCutAcross(elements, true);
      const isInside = left >= -2 && right <= innerWidth + 2;
      const isBetter = cut.size === 0 || [...cut].some(([clipper, count]) => (cutNow.get(clipper) ?? 0) < count);
      const losesBelow = countCutBelow(elements) - cutBelow > total(cut) - total(cutNow);
      if (isInside && isBetter && !losesBelow && wide.every((element) => widthOf(element) >= zoom * width - 2)) changes.absorb(steps);
      else steps.undo();
    }
    asOnPaper.undo();
  }
  var FLATTEST = 210 / 297;
  function askedSheetHeight(paperHeight) {
    const [width, height] = paperWish().size ?? [0, 0];
    if (width <= height) return paperHeight;
    return Math.min(paperHeight, Math.floor(innerWidth * Math.max(height / width, FLATTEST)));
  }
  function fitDrawnSheets(height, changes) {
    const { size } = paperWish();
    const breaksByItself = isWebKit() || CSS.supports("-moz-appearance", "none");
    if (breaksByItself || !size || size[0] <= innerWidth + 1 || zoomOf(document.documentElement) !== 1) return null;
    const expected = size[1] * innerWidth / size[0];
    const drawn = [];
    const counts = /* @__PURE__ */ new Set();
    for (const element of bodyElements().slice(1)) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= innerWidth * 0.9 || Math.abs(rect.height / expected - 1) >= 0.25) continue;
      drawn.push({ top: topOf(element), rect });
      counts.add(Math.round(height / rect.height));
    }
    for (const count of counts) {
      if (count < 2) continue;
      const share = height / count;
      const tops = [];
      for (let index = 0; index < count; index++) {
        const own = drawn.find(({ top, rect }) => Math.abs(top - index * share) < 4 && Math.abs(rect.height / share - 1) < 0.03);
        if (own) tops.push(own.top);
      }
      if (tops.length < count) continue;
      const step = (tops.at(-1) - tops[0]) / (count - 1);
      if (height > count * step + 2) return null;
      const sheet = Math.floor(step);
      const { body } = document;
      const zoom = zoomOf(body);
      changes.force(body, { zoom: String(zoom * sheet / step), width: `${widthOf(body) / zoom}px`, "box-sizing": "border-box" });
      return { height: count * sheet, sheet };
    }
    return null;
  }
  function endsBefore(height) {
    if (bodyElements().some((element) => element.getBoundingClientRect().bottom + scrollY > height + 1)) return false;
    return ![...seenTexts()].some(({ box, range }) => {
      const middles = [...range.getClientRects()].filter(({ width }) => width > 0).map(({ y, height: line }) => y + line / 2);
      return Math.max(...middles) + scrollY > height && getComputedStyle(box).overflowY === "visible" && clippers(box).length === 0;
    });
  }

  // packages/server-sdk/src/frame/client/print/panels.ts
  var TRIED_WIDTHS = [120, 480];
  var TRIED_ROOM = 100;
  var isFolded = (element) => {
    if (element.clientWidth > 0 || element.scrollHeight <= element.clientHeight + 40) return false;
    return holdsBack(element) && getComputedStyle(element).overflowX !== "visible";
  };
  function holdingStyles(element) {
    const { contain, paddingTop, paddingBottom } = getComputedStyle(element);
    const rest = contain.split(/\s+/).filter((word) => !/^(?:none|(?:inline-)?size)$/.test(word));
    const height = element.clientHeight - (parseFloat(paddingTop) || 0) - (parseFloat(paddingBottom) || 0);
    return {
      contain: rest.some((word) => word === "content" || word === "strict") ? "strict" : ["size", ...rest].join(" "),
      "contain-intrinsic-height": `${height}px`,
      "overflow-y": "hidden"
    };
  }
  var FoldedPanels = class {
    #panels = /* @__PURE__ */ new Map();
    #observer;
    /** `Observer`: the browser's own, which the page may have replaced. `onWidth` runs after a panel got another width. */
    constructor(Observer, onWidth) {
      let timer;
      this.#observer = new Observer(() => {
        timer ??= setTimeout(() => {
          timer = void 0;
          onWidth();
        });
      });
    }
    get any() {
      return this.#panels.size > 0;
    }
    get someOpen() {
      return [...this.#panels.values()].some((panel) => panel.isOpen);
    }
    /** Holds the folded panels outside of what grows. The result lets go of those that were not held before. */
    watch(growing2) {
      if (!CSS.supports("contain-intrinsic-height", "1px")) return () => {
      };
      const added = [];
      for (const element of document.body.querySelectorAll("*")) {
        if (growing2.has(element) || this.#panels.has(element) || !isFolded(element)) continue;
        const panel = { element, foldedWidth: element.offsetWidth, isOpen: false, held: new Changes(), styles: holdingStyles(element) };
        this.#panels.set(element, panel);
        added.push(panel);
        for (const watched of [element, ...childrenOf(element)]) this.#observer.observe(watched);
      }
      this.look();
      return () => {
        for (const { element, held } of added) {
          held.undo();
          this.#panels.delete(element);
          for (const watched of [element, ...childrenOf(element)]) this.#observer.unobserve(watched);
        }
      };
    }
    /** Finds out which panels have a width now and holds the others. Says whether one has opened. */
    look() {
      const panels = [...this.#panels.values()];
      const wereFolded = panels.filter((panel) => !panel.isOpen);
      for (const { held } of panels) held.undo();
      for (const panel of panels) panel.isOpen = panel.element.offsetWidth > panel.foldedWidth;
      for (const panel of panels) if (!panel.isOpen) panel.held.forceForNow(panel.element, panel.styles);
      return wereFolded.some((panel) => panel.isOpen);
    }
    /** Forgets all panels; they are as the page has them. */
    letGo() {
      this.#observer.disconnect();
      for (const { held } of this.#panels.values()) held.undo();
      this.#panels.clear();
    }
    /** A panel, or what it is in, is on its way to another width. */
    get areMoving() {
      return [...this.#panels.keys()].flatMap((element) => {
        const chain = foldedChain(element);
        return [...chain, chain.at(-1).parentElement ?? element];
      }).flatMap((element) => element.getAnimations?.() ?? []).some((animation) => animation instanceof CSSTransition && /width|flex|columns/.test(animation.transitionProperty));
    }
    /**
     * How long the page may get when its folded panels open on paper, or 0 when it stays within the window. Panels that do
     * not make it longer stay open from now on. `openAll` opens every box that scrolls.
     */
    heightOnceOpen(changes, openAll) {
      const folded = [...this.#panels.values()].filter((panel) => !panel.isOpen && panel.element.isConnected);
      if (folded.length === 0) return 0;
      const [still, opened] = [new Changes(), new Changes()];
      const closedHeight = pageHeight();
      const elements = folded.map(({ element }) => element);
      const chains = elements.filter((element) => !elements.some((other) => other !== element && other.contains(element))).map(foldedChain);
      let staysOpen = false;
      try {
        const moving = new Set(chains.flatMap((chain) => [...chain, chain.at(-1).parentElement ?? chain[0]]));
        for (const element of moving) still.force(element, { "transition-property": "none" });
        for (const { held } of folded) held.undo();
        openAll(opened);
        if (pageHeight() <= closedHeight) {
          staysOpen = true;
          changes.absorb(opened);
          for (const { element } of folded) this.#panels.delete(element);
          return 0;
        }
        for (const element of chains.flat()) opened.force(element, { "min-width": "1px" });
        openAll(opened);
        const longest = pageHeight();
        const height = Math.min(longest, Math.max(...TRIED_WIDTHS.map((width) => heightWithPanels(chains, width, openAll))) + TRIED_ROOM);
        return height > innerHeight ? height : 0;
      } catch {
        return 0;
      } finally {
        opened.undo();
        void document.body.offsetWidth;
        still.undo();
        if (!staysOpen) for (const { element, styles, held } of folded) held.forceForNow(element, styles);
      }
    }
  };
  function foldedChain(panel) {
    const around2 = ancestors(panel).filter((element) => element !== document.body);
    const end = around2.findIndex((element) => element.clientWidth >= TRIED_WIDTHS[0]);
    return [panel, ...around2.slice(0, end === -1 ? void 0 : end)];
  }
  function heightWithPanels(chains, width, openAll) {
    const trial = new Changes();
    const outermost = chains.map((chain) => chain.at(-1));
    const grids = new Set(outermost.flatMap(({ parentElement }) => parentElement && laysOutChildren(getComputedStyle(parentElement)) && getComputedStyle(parentElement).display.includes("grid") ? [parentElement] : []));
    const besides = (grid) => childrenOf(grid).filter((child) => !outermost.includes(child));
    const widthsBefore = new Map([...grids].flatMap(besides).map((child) => [child, child.clientWidth]));
    try {
      for (const element of chains.flat()) trial.force(element, { width: `${width}px`, "min-width": `${width}px`, "max-width": "none" });
      for (const grid of grids) {
        if (besides(grid).some((child) => child.clientWidth < widthsBefore.get(child))) continue;
        const panels = outermost.filter(({ parentElement }) => parentElement === grid).length;
        const padding = width * panels + parseFloat(getComputedStyle(grid).paddingRight);
        trial.force(grid, { width: `${grid.offsetWidth}px`, "box-sizing": "border-box", "padding-right": `${padding}px` });
      }
      openAll(trial);
      return pageHeight();
    } finally {
      trial.undo();
    }
  }

  // packages/server-sdk/src/frame/client/print/paper.ts
  var PAPER_HEIGHT = { portrait: 1056, landscape: 816 };
  var LONGEST_SHEET = 1160;
  var SPARE_ROOM = 40;
  function sizeOnPaper(page) {
    const { paper, isPlain, isMarginless, endsWithin, openHeight, hasRoundedWidth } = page;
    let { height, sheet } = page;
    if (isMarginless && sheet === height && endsWithin !== void 0) height = sheet = endsWithin;
    if (openHeight > height) height = sheet = openHeight;
    const bleeds = isMarginless && (sheet < height || height < paper || height % paper <= 1);
    const fillsPaper = bleeds && height + SPARE_ROOM > paper;
    if (isPlain && hasRoundedWidth && !fillsPaper && sheet === height) height = sheet = height + SPARE_ROOM;
    return { h: height, page: sheet, ...bleeds && { bleed: true } };
  }

  // packages/server-sdk/src/frame/client/print/show-rules.ts
  var ENTRANCE = ["transform", "translate", "scale", "rotate", "filter", "clip-path"];
  var LOOKS = ["opacity", ...ENTRANCE];
  var isNone = (value) => value === "" || value === "none";
  var isAnimated = ({ animationName }) => !isNone(animationName);
  function wholeSelector(rule) {
    const own = rule instanceof CSSStyleRule ? rule.selectorText : "";
    const outer = rule.parentRule ? wholeSelector(rule.parentRule) : "";
    if (!own || !outer) return own || outer;
    const [inner, around2] = own.includes(",") || outer.includes(",") ? [`:is(${own})`, `:is(${outer})`] : [own, outer];
    return own.includes("&") ? own.replaceAll("&", around2) : `${around2} ${inner}`;
  }
  function holdsNow(rule) {
    for (let at = rule.parentRule; at; at = at.parentRule) if (at instanceof CSSMediaRule && !matchMedia(at.media.mediaText).matches) return false;
    return true;
  }
  function* classesOf(selectors) {
    if (/[(\\:]/.test(selectors)) return;
    for (const selector of selectors.split(",").map((each) => each.trim()))
      for (const { 0: compound, index } of selector.matchAll(/[^\s>+~]+/g))
        for (const { 0: dotted, index: at } of compound.matchAll(/\.-?[a-z_][\w-]*/gi)) {
          const rest = compound.slice(0, at) + compound.slice(at + dotted.length);
          yield { name: dotted.slice(1), owner: selector.slice(0, index) + (rest || "*"), inside: selector.slice(index + compound.length) };
        }
  }
  function readShowRules() {
    const rules = [...pageRules()].map(({ rule }) => rule);
    const lastFrames = /* @__PURE__ */ new Map();
    for (const rule of rules) if (rule instanceof CSSKeyframesRule) lastFrames.set(rule.name, [...rule.cssRules].filter((frame) => frame instanceof CSSKeyframeRule).findLast(({ keyText }) => /100%|to/.test(keyText))?.style);
    const lookOf = (style) => {
      const animations = isAnimated(style) ? style.animationName.split(/,\s*/) : [];
      const sources = [...animations.flatMap((name) => lastFrames.get(name) ?? []), style];
      const unknown = animations.some((name) => !lastFrames.has(name)) ? "none" : "";
      return Object.fromEntries(LOOKS.map((name) => [name, sources.map((source) => source.getPropertyValue(name)).find(Boolean) ?? unknown]));
    };
    const found = { classes: [], onInteraction: [], pseudoOnInteraction: [] };
    for (const rule of rules) {
      const style = rule instanceof CSSStyleRule ? styleOf(rule) : null;
      if (!style) continue;
      const opacity = Number(style.opacity || "0");
      if (opacity >= 0.9)
        for (const selector of wholeSelector(rule).split(",")) {
          const element = selector.replace(/::?(?:before|after)\b/, "");
          const atRest = element.replace(/:(?:hover|focus[\w-]*|active)/g, "");
          if (atRest === element || !CSS.supports(`selector(${atRest})`)) continue;
          if (element !== selector) found.pseudoOnInteraction.push(atRest);
          else if (/:\S*[\s>+~]/.test(element)) found.onInteraction.push(atRest);
        }
      const shows = opacity >= 0.5 || isAnimated(style);
      if ((shows || LOOKS.some((name) => style.getPropertyValue(name))) && holdsNow(rule)) for (const each of classesOf(wholeSelector(rule))) found.classes.push({ ...each, shows, look: lookOf(style) });
    }
    return found;
  }

  // packages/server-sdk/src/frame/client/print/unfinished.ts
  var START_FIGURE = [/0(?:[.,]0+)?/, /0+(?::0+)+/, /0+\s*(?:\/|of)\s*\d[\d.,]*/].map((figure) => new RegExp(`^\\D{0,40}${figure.source}\\D{0,40}$`, "i"));
  var FILLED = ["img", "svg", "canvas", "video", "iframe", "input", "select", "textarea", "button"].join();
  var isDecorated = (style) => paints(style) || !isNone(style.boxShadow) || /[1-9]/.test(style.borderWidth);
  var isMovedAway = (style) => ENTRANCE.some((name) => name !== "filter" && !/^(?:none|matrix\(1, 0, 0, 1, 0, 0\)|)$/.test(style.getPropertyValue(name)));
  var fillsUp = ({ backgroundImage, backgroundSize }) => backgroundImage.includes("conic") || /(?<![\d.])0(?:%|px)/.test(backgroundSize);
  var growsSoon = ({ transitionProperty }) => /width|height|flex|inset|left|right|clip/.test(transitionProperty);
  function isOutOfItsBox(element, { clipPath, transform }) {
    if (clipPath.startsWith("inset(") && clipPath.includes("100%")) return true;
    const box = element.parentElement;
    if (!box || isNone(transform) || !cutsOff(getComputedStyle(box).overflow)) return false;
    const [own, around2] = [element.getBoundingClientRect(), box.getBoundingClientRect()];
    const isBeyond = (rect, other) => rect.left >= other.right - 1 || rect.top >= other.bottom - 1;
    return isBeyond(own, around2) || isBeyond(around2, own);
  }
  function isUnfinishedPseudo(element, pseudo, showsOnInteraction) {
    const style = getComputedStyle(element, pseudo);
    if (/^(?:none|normal|)$/.test(style.content)) return false;
    if (Number(style.opacity) < 0.03) return !showsOnInteraction(element);
    if (style.content.includes("counter") && [style, getComputedStyle(element)].some(({ counterReset }) => !isNone(counterReset))) return true;
    return isDecorated(style) && (style.width === "0px" !== (style.height === "0px") || fillsUp(style) || isMovedAway(style));
  }
  function awaitsScript(element, showsOnInteraction) {
    const text = (element.textContent ?? "").trim();
    if (START_FIGURE.some((figure) => figure.test(text))) return true;
    const style = getComputedStyle(element);
    const isMoving = isAnimated(style) || /[1-9]/.test(style.transitionDuration);
    const { width, height } = element.getBoundingClientRect();
    if (element instanceof SVGElement) return isMoving || !isNone(style.strokeDasharray) || element.matches("rect, circle, ellipse") && (width === 0 || height === 0);
    if (element.localName === "canvas" || fillsUp(style) || isOutOfItsBox(element, style)) return true;
    if ((element instanceof HTMLProgressElement || element instanceof HTMLMeterElement) && !element.value) return true;
    const { offsetWidth, offsetHeight } = element instanceof HTMLElement ? element : { offsetWidth: 0, offsetHeight: 0 };
    if (!element.matches("br, wbr") && offsetWidth > 0 && offsetHeight > 0 && (width === 0 || height === 0)) return true;
    if (isDecorated(style)) {
      if (width === 0 !== (height === 0) || growsSoon(style)) return true;
      const isEmpty = text === "" && !element.matches(FILLED) && !element.querySelector(FILLED);
      const isPartOfBar = isPlaced(style) && width < (element.parentElement?.clientWidth ?? 0) * 0.9;
      if (isEmpty && Math.max(offsetWidth, offsetHeight, width, height) > 20 && (isMoving || isPartOfBar || isMovedAway(style))) return true;
    }
    return isUnfinishedPseudo(element, "::before", showsOnInteraction) || isUnfinishedPseudo(element, "::after", showsOnInteraction);
  }

  // packages/server-sdk/src/frame/client/print/reveal.ts
  var SHOWN_NAMES = /* @__PURE__ */ new Set(["in", "inview", "in-view", "visible", "revealed", "shown", "animate", "animated", "appear", "appeared", "entered"]);
  var saysShown = (name) => SHOWN_NAMES.has(name.toLowerCase().replace(/^is-/, ""));
  var HIDDEN_PARTS = ["ans", "solution", "hint", "feedback", "expla", "correct", "spoiler", "quiz", "question", "toast", "tooltip", "copied", "invalid", "tab(?!le)", "menu", "modal", "dialog", "accord", "faq", "dropdown"];
  var HIDDEN_ON_PURPOSE = new RegExp(`(?<![a-z])(?:${HIDDEN_PARTS.join("|")})`, "i");
  var STATE_UTILITY = /(?:^|\s)\S*(?:hover|focus|peer|open|checked|data-|aria-)\S*:(?:opacity|visible)/;
  var BEFORE_UTILITY = /^-?(?:opacity|translate|scale|blur)-/;
  var words = (classes) => classes?.split(/\s+/).filter(Boolean) ?? [];
  var isAnyElement = ({ owner }) => owner.endsWith("*");
  function liesOn(element, other) {
    if (!other) return false;
    const [own, below] = [element.getBoundingClientRect(), other.getBoundingClientRect()];
    const [across, down] = sharedSize(own, below);
    return across > own.width / 2 && down > own.height / 2;
  }
  var standsFree = (element) => getComputedStyle(element).pointerEvents !== "none" && ![element.previousElementSibling, element.nextElementSibling].some((sibling) => sibling && liesOn(sibling, element));
  var valueOf = (element, name) => name === "transform" && element.computedStyleMap?.().get(name)?.toString() || getComputedStyle(element).getPropertyValue(name);
  function centredOnly(name, value) {
    const lengths = value.startsWith("translate(") ? value.slice("translate(".length, value.indexOf(")")) : value;
    const [x, y] = lengths.split(/[, ]+/);
    const kept = [x, y].map((length) => length === "-50%" ? length : "0px");
    if (!kept.includes("-50%")) return "none";
    return name === "transform" ? `translate(${kept.join()})` : kept.join(" ");
  }
  var Twins = class {
    #shown;
    #watched;
    /** By the class that was looked past: the shown elements by their kind. */
    #kinds = /* @__PURE__ */ new Map();
    #looks = /* @__PURE__ */ new Map();
    constructor(watched) {
      this.#watched = watched;
      const moving = new Set((document.getAnimations?.() ?? []).filter(({ playState }) => playState === "running").map(({ effect }) => effect instanceof KeyframeEffect && !effect.pseudoElement ? effect.target : null));
      this.#shown = [...document.querySelectorAll("body *")].filter((element) => !moving.has(element) && Number(getComputedStyle(element).opacity) >= 0.9);
    }
    /** Tag and classes from before it was shown, without what only says how it looked then. */
    #kindOf(element, without) {
      const classes = this.#watched.has(element) ? words(this.#watched.get(element)) : [...element.classList];
      return [element.tagName, ...classes.filter((name) => name !== without && !BEFORE_UTILITY.test(name))].join(" ");
    }
    /** What the shown elements of its kind agree on, but for the class `without`; null when there are none. */
    lookFor(element, without = "") {
      const kind = this.#kindOf(element, without);
      if (!kind.includes(" ")) return null;
      let kinds = this.#kinds.get(without);
      if (!kinds) {
        this.#kinds.set(without, kinds = /* @__PURE__ */ new Map());
        for (const shown of this.#shown) {
          const its = this.#kindOf(shown, without);
          const same = kinds.get(its);
          if (same) same.push(shown);
          else kinds.set(its, [shown]);
        }
      }
      const twins = kinds.get(kind);
      if (!twins) return null;
      let look = this.#looks.get(twins);
      if (!look) {
        const agreed = Object.fromEntries(ENTRANCE.map((name) => {
          const values = new Set(twins.map((twin) => valueOf(twin, name)));
          return [name, values.size === 1 ? [...values][0] : ""];
        }));
        this.#looks.set(twins, agreed);
        look = agreed;
      }
      return look;
    }
  };
  function shownLook(element, rules, twin) {
    const ruled = (name) => rules.map((look) => look[name]).filter(Boolean).at(-1) ?? "";
    const styles = { opacity: Number(ruled("opacity")) > 0 ? String(Number(ruled("opacity"))) : "1" };
    const inline = styleOf(element);
    const fadesInline = !!inline?.opacity;
    for (const name of ENTRANCE) {
      const isInline = !!inline?.getPropertyValue(name);
      if (isInline && !fadesInline) continue;
      const now = valueOf(element, name);
      const isGuess = !twin && rules.length === 0 && fadesInline === isInline;
      const look = twin?.[name] || ruled(name) || (isGuess ? centredOnly(name, now) : "");
      if (look && !(isNone(look) && isNone(now))) styles[name] = look;
    }
    return styles;
  }
  function revealUnseen(changes, { watched, touched }) {
    const plan = /* @__PURE__ */ new Map();
    const [withBack, unseen, waiting] = [[], [], []];
    for (const element of document.querySelectorAll("body *")) {
      const style = getComputedStyle(element);
      if (style.contentVisibility === "auto") planStyles(plan, element, { "content-visibility": "visible" });
      if (style.backfaceVisibility === "hidden" && style.transformStyle !== "preserve-3d") withBack.push(element);
      if (Number(style.opacity || "1") < UNSEEN_OPACITY) unseen.push(element);
      if (watched.has(element)) waiting.push(element);
    }
    if (unseen.length > 0) {
      const show = new Reveal(plan, waiting, unseen, { watched, touched });
      for (const element of unseen.reverse()) show.look(element);
    }
    applyPlan(plan, changes);
    return withBack;
  }
  var Reveal = class {
    #plan;
    #history;
    #rules = readShowRules();
    /** Rules that show something inside an element once that one has come into view. */
    #fromOutside;
    #twins;
    constructor(plan, waiting, unseen, history) {
      this.#plan = plan;
      this.#history = history;
      this.#twins = new Twins(history.watched);
      const showing = this.#rules.classes.filter(({ shows }) => shows);
      const waitingUnseen = unseen.filter((element) => history.watched.has(element));
      const isStillWaited = (rule) => rule.inside === "" && (!isAnyElement(rule) || saysShown(rule.name)) && waitingUnseen.some((element) => !element.classList.contains(rule.name) && element.matches(rule.owner));
      const awaited = new Set(showing.filter(isStillWaited).map(({ name }) => name));
      const hasCome = (rule) => waiting.some((element) => element.matches(rule.owner) && this.#hasGained(element, rule.name) && !history.touched.has(element));
      this.#fromOutside = showing.filter((rule) => rule.inside !== "" && saysShown(rule.name) && !/reveal|shown/i.test(rule.name) && (awaited.has(rule.name) || hasCome(rule)));
    }
    look(element) {
      const { watched, touched } = this.#history;
      const outside = this.#ruleFromOutside(element);
      const isWaiting = watched.has(element) && !touched.has(element) && !STATE_UTILITY.test(element.classList.value) && ![...element.classList].some((name2) => this.#hasGained(element, name2));
      if (!(outside || isWaiting) || !standsFree(element)) return;
      const parts = [...element.querySelectorAll("*")];
      if (!parts.every((part) => this.#willShow(part))) return;
      const showsPseudo = (part) => this.#showsOnInteraction(part, this.#rules.pseudoOnInteraction);
      if ([element, ...parts].some((part) => awaitsScript(part, showsPseudo))) return;
      const isAbout = (rule) => element.matches(rule.owner + rule.inside);
      const matching = this.#rules.classes.filter((rule) => (!isAnyElement(rule) || saysShown(rule.name)) && isAbout(rule));
      const name = (outside ?? matching.find(({ shows }) => shows) ?? matching.find(({ look }) => Number(look.opacity) > 0))?.name;
      const looks = this.#rules.classes.filter((rule) => rule.name === name && isAbout(rule)).map(({ look }) => look);
      planStyles(this.#plan, element, shownLook(element, looks, this.#twins.lookFor(element, name)));
    }
    /** The class came after the page had begun to wait for the element. */
    #hasGained(element, name) {
      return element.classList.contains(name) && !words(this.#history.watched.get(element)).includes(name);
    }
    #ruleFromOutside(element) {
      return this.#fromOutside.find(({ name, owner, inside }) => {
        if (HIDDEN_ON_PURPOSE.test(owner + inside) || !element.matches(owner + inside)) return false;
        for (let at = element.parentElement; at; at = at.parentElement) if (this.#history.watched.has(at) && at.matches(owner)) return !at.classList.contains(name);
        return false;
      });
    }
    #showsOnInteraction(element, selectors) {
      return STATE_UTILITY.test(element.getAttribute("class") ?? "") || selectors.some((selector) => element.matches(selector));
    }
    /** The part is visible, will be, or waits for the pointer: nothing is missing when it is shown as it is. */
    #willShow(part) {
      const { opacity, visibility } = getComputedStyle(part);
      if (Number(opacity || "1") >= UNSEEN_OPACITY && visibility !== "hidden") return true;
      return this.#plan.get(part)?.opacity !== void 0 || this.#showsOnInteraction(part, this.#rules.onInteraction);
    }
  };

  // packages/server-sdk/src/frame/client/print/still-paint.ts
  var keyframeName = (property) => property.replace(/^-/, "").replace(/-(\w)/g, (_all, letter) => letter.toUpperCase());
  function paintStill(element, paint, changes, pseudoElement) {
    const pictureBefore = getComputedStyle(element).backgroundImage;
    const frame = Object.fromEntries(Object.entries(paint).map(([property, value]) => [keyframeName(property), value]));
    const animation = element.animate([frame, frame], { duration: 1, fill: "both", ...pseudoElement && { pseudoElement } });
    changes.add(() => animation.cancel());
    const picture = paint["background-image"];
    const style = styleOf(element);
    if (!picture || pseudoElement || !style || getComputedStyle(element).backgroundImage !== pictureBefore) return;
    if (Array.from(style).includes("background-image") && !style.getPropertyValue("background-image")) return;
    changes.forceForNow(element, { "background-image": picture });
  }

  // packages/server-sdk/src/frame/client/print/gradient-text.ts
  var PSEUDO = ["::before", "::after"];
  var CLEAR = "rgba(0, 0, 0, 0)";
  var READABLE = 3;
  var fillsLetters = ({ backgroundClip, backgroundImage }) => backgroundClip.includes("text") && backgroundImage.includes("gradient(");
  function hasEdges(gradient) {
    const places = [...gradient.matchAll(/\)((?: -?[\d.]+(?:%|px)){1,2})/g)].flatMap(([, stops]) => stops.trim().split(" "));
    return places.some((place, index) => {
      if (index === 0) return false;
      const [at, before] = [parseFloat(place), places[index - 1]];
      return at <= 0 || place.endsWith("%") === before.endsWith("%") && at <= parseFloat(before);
    });
  }
  function isPattern(image, size = "auto") {
    const fillsBox = (part) => part === "" || part === "auto" || part === "cover" || part.endsWith("%") && parseFloat(part) >= 100;
    return image.split("gradient(").some(hasEdges) || !size.split(/[ ,]+/).every(fillsBox);
  }
  function letterColors(style) {
    const { backgroundClip, backgroundImage, backgroundSize } = style;
    const fillsOnlyLetters = fillsLetters(style) && backgroundClip.split(", ").every((clip) => clip === "text");
    if (!fillsOnlyLetters || backgroundImage.includes("calc(") || isPattern(backgroundImage, backgroundSize)) return [];
    return gradientColors(backgroundImage).filter((color) => !isFaint(color));
  }
  function hasPaintedPseudo(element) {
    return PSEUDO.some((pseudo) => {
      const style = getComputedStyle(element, pseudo);
      return /^["']/.test(style.content) && !fillsLetters(style) && (style.backgroundImage !== "none" || !isFaint(style.backgroundColor));
    });
  }
  function groundUnder(element) {
    for (let at = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (fillsLetters(style)) continue;
      if (style.backgroundImage.includes("url(") || hasPaintedPseudo(at)) return null;
      const colors = gradientColors(style.backgroundImage);
      const isEven = colors.every((color) => !isFaint(color) && contrast(color, colors[0]) < READABLE) && /^(?:auto(?: auto)?|cover|100% 100%|)$/.test(style.backgroundSize);
      if (!isEven && colors.some((color) => !isFaint(color))) return null;
      const ground = [...colors, style.backgroundColor].find((color) => !isFaint(color));
      if (ground) return ground;
    }
    return "#fff";
  }
  function liesOnSomething(element) {
    const { left, top, width, height } = element.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    return [...document.querySelectorAll("body *")].some((other) => {
      const rect = other.getBoundingClientRect();
      if (rect.left > x || rect.right < x || rect.top > y || rect.bottom < y || other.contains(element) || element.contains(other) || !isSeen(other)) return false;
      const { backgroundColor, backgroundImage } = getComputedStyle(other);
      return other.matches(PICTURES) || backgroundImage !== "none" || !isFaint(backgroundColor);
    });
  }
  function letterColor(colors, element, standsOn = element) {
    const [first] = colors;
    const ground = groundUnder(standsOn);
    if (ground === null) return first;
    const isReadable = (color) => !isFaint(color) && contrast(color, ground) >= READABLE;
    if (isReadable(first) || liesOnSomething(element)) return first;
    const others = [getComputedStyle(element).color, getComputedStyle(document.body).color, "#000", "#fff"];
    return [...colors, ...others].find(isReadable) ?? first;
  }
  function writePlain(element, changes, transitions) {
    const colors = letterColors(getComputedStyle(element));
    if (colors.length === 0) return;
    const color = letterColor(colors, element, element.parentElement ?? element);
    changes.add(() => transitions.settleIn(element));
    const inside = [...element.querySelectorAll("*")];
    const ownFill = inside.filter((part) => fillsLetters(getComputedStyle(part)));
    const written2 = [element, ...inside.filter((part) => !ownFill.some((other) => other.contains(part)))];
    const fillOf = (style) => style.webkitTextFillColor || style.color;
    for (const part of ownFill) if (isFaint(fillOf(getComputedStyle(part)))) changes.forceForNow(part, { "-webkit-text-fill-color": CLEAR });
    for (const part of [element, ...inside]) {
      for (const pseudo of PSEUDO) {
        const style = getComputedStyle(part, pseudo);
        if (/^["']./.test(style.content) && fillsLetters(style) && isFaint(style.webkitTextFillColor)) paintStill(part, { "-webkit-text-fill-color": CLEAR }, changes, pseudo);
      }
    }
    for (const part of written2) if (isFaint(getComputedStyle(part).color)) changes.forceForNow(part, { color });
    transitions.settleIn(element);
    for (const part of written2) if (isFaint(fillOf(getComputedStyle(part)))) changes.forceForNow(part, { "-webkit-text-fill-color": color });
    transitions.settleIn(element);
    paintStill(element, { "background-image": "none" }, changes);
  }

  // packages/server-sdk/src/frame/client/print/safari-paint.ts
  var SVG = "http://www.w3.org/2000/svg";
  var HTML = "http://www.w3.org/1999/xhtml";
  var SAME = "<feMerge><feMergeNode/></feMerge>";
  var FILTER_ID = "oa-print-as-picture";
  var MOST_ELEMENTS = 2e4;
  var MOST_PICTURES = 300;
  var LOAD_AT_MS = [0, 300];
  function mapGradients(image, change) {
    let written2 = "";
    let from = 0;
    for (const { index } of image.matchAll(/[a-z-]+-gradient\(/g)) {
      if (index < from) continue;
      let [at, open] = [image.indexOf("(", index) + 1, 1];
      for (; open > 0 && at < image.length; at++) open += image[at] === "(" ? 1 : image[at] === ")" ? -1 : 0;
      written2 += image.slice(from, index) + change(image.slice(index, at));
      from = at;
    }
    return written2 + image.slice(from);
  }
  var letsThrough = (css) => css.includes("rgba") || css.includes("transparent") || css.includes("/ ");
  var escaped = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  function pictureOf(declarations) {
    const box = `<div style="${escaped(`box-sizing:border-box;height:100%;${declarations}`)}"/>`;
    const filter = `<filter id="same" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${SAME}</filter>`;
    const svg = `<svg xmlns="${SVG}">${filter}<foreignObject width="100%" height="100%"><div xmlns="${HTML}" style="height:100%;filter:url(#same)">${box}</div></foreignObject></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }
  var pictureIn = (paint) => [...Object.values(paint).join(" ").matchAll(/url\("(data:image\/svg\+xml,[^"]*foreignObject[^"]*)"\)/g)].map(([, address]) => address);
  var isBoxPaint = (name) => name === "color" || /^(?:background|mask|-webkit-mask|padding)/.test(name) || /^border-.*-(?:color|width|style|radius)$/.test(name);
  function paintOf(style, isEmpty) {
    if (fillsLetters(style)) return {};
    const { backgroundImage, color } = style;
    const mask = style.getPropertyValue("mask-image");
    const paint = {};
    const becomesPicture = isEmpty && !backgroundImage.includes("url(");
    const drawsPattern = !becomesPicture && mask.startsWith("linear") && isPattern(mask);
    if (mask.includes("gradient(") && !mask.includes("url(") && !drawsPattern) {
      if (becomesPicture) {
        const declarations = Array.from(style).filter(isBoxPaint).map((name) => `${name}:${style.getPropertyValue(name)}`);
        return { "mask-image": "none", "border-color": "transparent", background: `${pictureOf(declarations.join(";"))} 0 0/100% 100% no-repeat border-box` };
      }
      paint["mask-image"] = "none";
    }
    const asPicture = (gradient) => pictureOf(`${/currentcolor/i.test(gradient) ? `color:${color};` : ""}background:${gradient}`);
    const image = mapGradients(backgroundImage, (gradient) => /^(?:repeating-)?conic/.test(gradient) || letsThrough(gradient) ? asPicture(gradient) : gradient);
    if (image !== backgroundImage) paint["background-image"] = image;
    return paint;
  }
  function fadesInto(paint) {
    const LINKS = 4;
    let id = /^url\("[^"]*#([^"]+)"/.exec(paint)?.[1];
    for (let link = 0; id && link <= LINKS; link++) {
      const gradient = document.getElementById(id);
      const stops = [...gradient?.querySelectorAll("stop") ?? []].map((stop) => getComputedStyle(stop));
      if (stops.length > 0) return stops.some(({ stopOpacity, stopColor }) => Number(stopOpacity) < 1 || letsThrough(stopColor));
      id = gradient instanceof SVGGradientElement ? gradient.href.baseVal.slice(1) : void 0;
    }
    return false;
  }
  function needsFilter(shape) {
    const style = getComputedStyle(shape);
    if (style.filter !== "none" || !(fadesInto(style.fill) || fadesInto(style.stroke))) return false;
    if ([style.markerStart, style.markerMid, style.markerEnd].some((marker) => marker.includes("url"))) return false;
    const { width, height } = shape.getBBox();
    return style.stroke === "none" || Math.min(width, height) > parseFloat(style.strokeWidth);
  }
  function findRepaints() {
    const boxes = [];
    const shapes = [];
    const letters = [];
    const pictures = /* @__PURE__ */ new Set();
    const add = (repaint) => {
      const own = pictureIn(repaint.paint);
      if (Object.keys(repaint.paint).length === 0 || pictures.size >= MOST_PICTURES && own.some((address) => !pictures.has(address))) return;
      own.forEach((address) => pictures.add(address));
      boxes.push(repaint);
    };
    for (const element of [...document.querySelectorAll("*")].slice(0, MOST_ELEMENTS)) {
      if (element instanceof SVGElement && element.ownerSVGElement) {
        if ((element instanceof SVGGeometryElement || element instanceof SVGUseElement) && needsFilter(element)) shapes.push(element);
        continue;
      }
      if (element.checkVisibility?.() === false) continue;
      const style = getComputedStyle(element);
      if (letterColors(style).length > 0) letters.push(element);
      const isEmpty = !element.firstElementChild && !hasText(element) && !element.matches("img, video, canvas, iframe, object, embed, input, svg");
      add({ element, paint: paintOf(style, isEmpty) });
      for (const pseudo of PSEUDO) {
        const own = getComputedStyle(element, pseudo);
        if (/^(?:none|normal|)$/.test(own.content)) continue;
        const colors = letterColors(own);
        const isClear = isFaint(own.webkitTextFillColor || own.color);
        const plain = () => ({ ...isClear && { "-webkit-text-fill-color": letterColor(colors, element) }, "background-image": "none" });
        add({ element, pseudo, paint: colors.length > 0 ? plain() : paintOf(own, own.content === '""' || own.content === "''") });
      }
    }
    return { boxes, shapes, letters };
  }
  function addFilter(changes) {
    const holder = document.createElement("div");
    holder.style.cssText = "all:initial!important;position:absolute!important";
    holder.innerHTML = `<svg xmlns="${SVG}" width="0" height="0" style="all:initial!important"><filter id="${FILTER_ID}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${SAME}</filter></svg>`;
    document.documentElement.append(holder);
    changes.add(() => holder.remove());
  }
  function repaintForSafari(changes, transitions) {
    if (!isAppleBrowser()) return;
    const onPaper = new Changes();
    let loaded = [];
    let areRefused = false;
    const load = (address, onLoad = () => {
    }) => {
      const image = new Image();
      image.addEventListener("error", () => areRefused = true);
      image.addEventListener("load", onLoad);
      image.src = address;
      loaded.push(image);
    };
    const loadPictures = () => {
      const [first, ...others] = new Set(findRepaints().boxes.flatMap(({ paint }) => pictureIn(paint)));
      if (first && !areRefused) load(first, () => others.forEach((address) => load(address)));
    };
    const repaint = () => {
      const { boxes, shapes, letters } = findRepaints();
      for (const element of letters.reverse()) tried(() => writePlain(element, onPaper, transitions));
      for (const { element, pseudo, paint } of boxes) if (!areRefused || pictureIn(paint).length === 0) tried(() => paintStill(element, paint, onPaper, pseudo));
      if (shapes.length === 0) return;
      addFilter(onPaper);
      for (const shape of shapes) onPaper.forceForNow(shape, { filter: `url(#${FILTER_ID})` });
    };
    const paper = matchMedia("print");
    const onMedium = () => {
      onPaper.undo();
      if (paper.matches) tried(repaint);
    };
    const timers = LOAD_AT_MS.map((delay) => setTimeout(() => tried(loadPictures), delay));
    changes.add(() => {
      timers.forEach(clearTimeout);
      loaded = [];
      onPaper.undo();
    });
    changes.listen(paper, "change", onMedium);
  }

  // packages/server-sdk/src/frame/client/print/sheets.ts
  function moveTo(element, top, sheet, changes) {
    const before = { value: element.style.getPropertyValue("margin-top"), priority: element.style.getPropertyPriority("margin-top") };
    changes.add(() => element.style.setProperty("margin-top", before.value, before.priority));
    const topWith = (margin) => {
      element.style.setProperty("margin-top", `${margin}px`);
      return topOf(element);
    };
    const far = topWith(2 * sheet);
    const near = topWith(sheet);
    const perPixel = (far - near) / sheet || 1;
    topWith(sheet + (top - near) / perPixel);
  }
  function layOutSheets(changes, slides, grownLists, { longest, paper }) {
    const hasList = (part) => [...grownLists].some((list) => part.contains(list));
    const heightOf = (part) => part.getBoundingClientRect().height;
    for (const slide of slides) {
      const height = heightOf(slide);
      const runsOn = height > longest && hasList(slide);
      if (!runsOn && topOf(slide) + height > longest) changes.force(slide, { "break-before": "page" });
    }
    const parts = [{ start: null, top: 0, length: 0 }];
    const endPart = (at) => {
      const part = parts.at(-1);
      part.length = at - part.top;
    };
    for (const start of bodyElements().slice(1)) {
      if (getComputedStyle(start).breakBefore !== "page") continue;
      const top = topOf(start);
      if (top <= parts.at(-1).top) continue;
      endPart(top);
      parts.push({ start, top, length: 0 });
    }
    const whole = document.documentElement.scrollHeight;
    endPart(whole);
    let sheet = Math.ceil(Math.max(...parts.map(({ length }) => length)));
    if (sheet > longest && (slides.size > 0 || grownLists.size > 0 && parts.length > 1)) {
      const fitting = parts.map(({ length }) => length).filter((length) => length <= longest);
      const plainSlides = [...slides].filter((slide) => !hasList(slide));
      sheet = Math.ceil(Math.max(...fitting, ...plainSlides.map(heightOf), plainSlides.length === 0 ? paper : 0));
    }
    if (sheet > longest || sheet <= 0) return { height: whole, sheet: whole };
    let count = 0;
    for (const { start, length } of parts) {
      if (start) moveTo(start, count * sheet, sheet, changes);
      count += Math.max(1, Math.ceil(length / sheet));
    }
    return { height: count * sheet, sheet };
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
    const [zoomed2, plain] = [measure(zoom), measure(1)];
    return Math.max(zoomed2.size / plain.size, zoomed2.share / plain.share || 0);
  }
  var enlargesZoomedText = (sizeAdjust = "100%") => isTouchWebKit() && growthAt(0.5, sizeAdjust, 100) >= 1.5;
  function smallestTextSize() {
    const smallest = Math.round(2 * growthAt(0.01, "100%", 20)) / 10;
    return smallest > 1.5 ? smallest : 0;
  }
  var DATE_FIELDS = ["date", "datetime-local", "month", "time", "week"].map((type) => `[type=${type}]`).join();
  var PAPER_TEXT = "@layer own{body{-webkit-text-size-adjust:100%!important}}";
  var ON_PAPER = `@media print{${PAPER_TEXT}}`;

  // packages/server-sdk/src/frame/client/print/slideshow.ts
  var namesOf = (element) => [...element.classList, element.id].filter(Boolean);
  var isSlideName = (name) => /^(?:[\w-]*[-_])?slide(?:[-_]?\d+)?$/i.test(name);
  var isNeighbourName = (name) => /(?:prev|previous|next|current)[-_]slide/i.test(name);
  var isDeckName = (name) => /(?:^|[_-])(?:deck|slides|slideshow|presentation|stage)(?![a-z])/i.test(name);
  var STAGE = "deck-stage";
  var isOnStage = (slide) => slide.parentElement?.localName === STAGE;
  var holderOf = (slide) => (isOnStage(slide) ? slide.parentElement : slide).parentElement;
  function slidesIn(deck) {
    const children = childrenOf(deck).filter((child) => child instanceof HTMLElement);
    if (deck.localName === STAGE) return children.filter((child) => !child.matches("style, script, template, [data-deck-skip], [hidden], [slot]"));
    const slides = children.filter((child) => {
      if (child.matches("button, a")) return false;
      const names = namesOf(child);
      return (child.matches("[data-slide]") || names.some(isSlideName)) && (child.classList.contains("slide") || !names.some(isNeighbourName));
    });
    return slides.length < 2 && namesOf(deck).some(isDeckName) ? children.filter((child) => child.matches("section, article")) : slides;
  }
  function shownShare(slide) {
    const { top, right, bottom, left } = slide.getBoundingClientRect();
    const { visibility, opacity } = getComputedStyle(slide);
    if (visibility === "hidden" || Number(opacity || 1) < 0.5 || Math.min(bottom, innerHeight) <= Math.max(top, 0)) return 0;
    return Math.max(0, Math.min(right, innerWidth) - Math.max(left, 0)) / innerWidth;
  }
  var slidesOnShow = (slides) => slides.filter((slide) => shownShare(slide) > 0.05);
  function isInLongScroller(element) {
    for (let at = element; at; at = at.parentElement) if (scrolls(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight * 1.25) return true;
    return false;
  }
  var MOST_TEXT_BESIDE = 600;
  function findSlideshow() {
    const { documentElement: root, body } = document;
    if (!body || zoomOf(root) !== 1 || root.scrollHeight > innerHeight * 1.25) return null;
    for (const deck of bodyElements()) {
      const slides = slidesIn(deck);
      const [shown, ...others] = slides.length > 1 ? slidesOnShow(slides) : [];
      if (!shown || others.length > 0 || shownShare(shown) <= 0.5) continue;
      if (shown.offsetHeight < shown.offsetWidth / 4 || isInLongScroller(deck)) return null;
      const letters = slides.filter((slide) => slide.getClientRects().length > 0).reduce((sum, slide) => sum + slide.innerText.length, 0);
      return body.innerText.length - letters < MOST_TEXT_BESIDE ? { slides, shown, printed: /* @__PURE__ */ new Map() } : null;
    }
    return null;
  }
  var PLACING = /* @__PURE__ */ new Set(["display", "opacity", "visibility", "position", "top", "right", "bottom", "left", "transform", "translate"]);
  function readPlacingRules(reading) {
    const rules = [];
    for (const { rule, onlyPrint } of pageRules()) {
      const style = onlyPrint && rule instanceof CSSStyleRule ? styleOf(rule) : null;
      const names = Array.from(style ?? []).filter((name) => PLACING.has(name));
      if (!style || names.length === 0 || !(rule instanceof CSSStyleRule)) continue;
      rules.push({ selector: rule.selectorText, styles: Object.fromEntries(names.map((name) => [name, inPixels(style.getPropertyValue(name), reading)])) });
    }
    return rules;
  }
  var saidAbout = (element, rules) => Object.assign({}, ...rules.filter(({ selector }) => element.matches(selector)).map(({ styles }) => styles));
  function readPrintedPart(part, rules, isSlideSeen) {
    const said = saidAbout(part, rules);
    if (!said.display && !said.opacity && !said.visibility) return null;
    const { display, opacity, position, visibility, transform } = getComputedStyle(part);
    const isOwnVisibility = isSlideSeen || visibility !== "hidden" || said.visibility === "hidden";
    const ownVisibility = isOwnVisibility ? visibility : said.visibility === "visible" ? "visible" : "";
    const shows = display !== "none" && ownVisibility !== "hidden" && opacity !== "0";
    const isHidden = said.display === "none" && display === "none" || said.opacity === "0" && opacity === "0" || said.visibility === "hidden" && isSlideSeen && ownVisibility === "hidden";
    if (!shows && !isHidden) return null;
    const { transform: move, ...rest } = said;
    const styles = { ...rest, ...move && !(move === "none" && transform !== "none") && { transform: move }, display, opacity, position };
    return { shows, styles: ownVisibility ? { ...styles, visibility: ownVisibility } : styles };
  }
  var MOST_PRINTED_BESIDE = 200;
  function hasOwnSheet(slide) {
    const { breakBefore, breakAfter } = getComputedStyle(slide);
    return breakBefore === "page" || breakAfter === "page" || slide.offsetWidth > innerWidth / 2 && slide.offsetHeight > slide.offsetWidth / 2;
  }
  function chooseSlideshow(reading, isSlow) {
    const show = findSlideshow();
    if (!show) return null;
    const { slides, printed } = show;
    const areApart = () => new Set(slides.map((slide) => slide.getBoundingClientRect().top)).size === slides.length;
    const wereApart = areApart();
    const hiddenBeside = [...document.body.querySelectorAll("*")].filter((element) => !isSeen(element) && !slides.some((slide) => slide.contains(element)));
    const trial = new Changes();
    let isDocument = false;
    try {
      const rules = readPlacingRules(reading);
      for (const animation of document.getAnimations?.() ?? []) {
        const target = isSlow(animation) && animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
        if (target) trial.force(target, { "transition-property": getComputedStyle(target).transitionProperty });
      }
      trial.sheet("*{transition:none!important}");
      trial.add(() => void document.body.offsetHeight);
      readRules(document, reading, trial);
      for (const slide of slides) {
        const isSlideSeen = isSeen(slide);
        for (const part of slide.querySelectorAll("*")) {
          const state = readPrintedPart(part, rules, isSlideSeen);
          if (state) printed.set(part, state);
        }
      }
      const hidden2 = new Set(hiddenBeside);
      const broughtOut = hiddenBeside.filter((element) => isSeen(element) && !hidden2.has(element.parentElement) && rules.some(({ selector }) => element.matches(selector)));
      const letters = broughtOut.reduce((sum, element) => sum + (element.innerText ?? "").length, 0);
      isDocument = letters > MOST_PRINTED_BESIDE && areApart() && !wereApart || !findSlideshow() && slides.filter(hasOwnSheet).length <= slides.length / 2;
    } catch {
    } finally {
      trial.undo();
    }
    return isDocument ? null : show;
  }

  // packages/server-sdk/src/frame/client/print/slide-copy.ts
  var SLOT = "data-oa-print-slide";
  var STAGE_COPY = "data-oa-print-stage";
  function pin(element, styles) {
    for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important");
  }
  function plainBox(styles) {
    const box = document.createElement("div");
    pin(box, { margin: "0", padding: "0", border: "0", display: "block", "min-width": "0", transform: "none", translate: "none", ...styles });
    return box;
  }
  var ON_SHOW = ["active", "current", "on", "show", "shown", "visible", "present", "open", "selected"];
  var NOT_ON_SHOW = ["hidden", "inert", "inactive", "off", "past", "future", "prev", "previous", "next"];
  var stateWord = (name) => name.toLowerCase().replace(/^(?:is-|[\w-]+(?:--|__|-is-))/, "");
  var saysOnShow = (name) => ON_SHOW.includes(stateWord(name));
  var saysNotOnShow = (name) => NOT_ON_SHOW.includes(stateWord(name));
  var isState = (name) => saysOnShow(name) || saysNotOnShow(name);
  var WRITTEN_STATE = ["display", "visibility", "opacity", "transform", "translate", "clip-path", "left", "top", "z-index", "pointer-events"];
  function copyOnShow(slide, { slides, shown }) {
    const copy = slide.cloneNode(true);
    if (isOnStage(shown)) {
      copy.setAttribute("data-deck-active", "");
      pin(copy, { position: "absolute", inset: "0", width: "100%", height: "100%", "box-sizing": "border-box", overflow: "hidden" });
      return copy;
    }
    if (slide === shown) return copy;
    for (const name of slide.classList) if (saysNotOnShow(name) && !shown.classList.contains(name)) copy.classList.remove(name);
    const others = slides.filter((other) => other !== shown);
    for (const name of shown.classList) if (saysOnShow(name) && !others.every((other) => other.classList.contains(name))) copy.classList.add(name);
    for (const name of /* @__PURE__ */ new Set([...shown.getAttributeNames(), ...slide.getAttributeNames()])) {
      const word = name.replace(/^(?:data|aria)-/, "");
      if (word !== "state" && !isState(word)) continue;
      const value = shown.getAttribute(name);
      if (value === null) copy.removeAttribute(name);
      else copy.setAttribute(name, value);
    }
    for (const name of WRITTEN_STATE) copy.style.setProperty(name, shown.style.getPropertyValue(name));
    return copy;
  }
  function replaceStage(page, shown, sheetHeight) {
    const stage = isOnStage(shown) ? page.querySelector("deck-stage") : null;
    if (!stage) return;
    const { offsetWidth: width, offsetHeight: height } = shown;
    const scale = Math.min(innerWidth / width, sheetHeight / height);
    const original = shown.parentElement;
    const { backgroundColor, color, fontFamily } = getComputedStyle(shown.assignedSlot?.parentElement ?? original);
    const frame = plainBox({
      position: "fixed",
      left: `calc(50% - ${width * scale / 2}px)`,
      top: `${(sheetHeight - height * scale) / 2}px`,
      width: `${width}px`,
      height: `${height}px`,
      scale: String(scale),
      "transform-origin": "0 0",
      background: backgroundColor
    });
    Object.assign(frame.style, { color, fontFamily });
    copyVariables(original, frame);
    const copy = document.createElementNS(null, stage.localName);
    for (const { name, value } of stage.attributes) copy.setAttribute(name, value);
    copy.setAttribute(STAGE_COPY, "");
    copy.append(...stage.querySelectorAll(`[${SLOT}]`));
    const rule = document.createElement("style");
    rule.textContent = `[${STAGE_COPY}]{display:contents!important}`;
    frame.append(rule, copy);
    stage.replaceWith(frame);
  }
  function copyVariables(from, to) {
    for (const name of from.style) if (name.startsWith("--")) to.style.setProperty(name, from.style.getPropertyValue(name));
  }
  function copyContents(copy, original) {
    const STATEFUL = "canvas, input, textarea, select";
    const sources = original.querySelectorAll(STATEFUL);
    copy.querySelectorAll(STATEFUL).forEach((element, index) => {
      const source = sources[index];
      if (element instanceof HTMLCanvasElement) {
        if (source instanceof HTMLCanvasElement && source.width > 0 && source.height > 0) element.getContext("2d")?.drawImage(source, 0, 0);
        return;
      }
      element.removeAttribute("name");
      if (element instanceof HTMLInputElement && source instanceof HTMLInputElement) {
        if (element.type === "file") return;
        element.value = source.value;
        element.checked = source.checked;
      } else if (element instanceof HTMLTextAreaElement && source instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement && source instanceof HTMLSelectElement) element.value = source.value;
    });
  }
  function writeSlideNumber(page, number, { slides, shown }) {
    const count = `0*${slides.indexOf(shown) + 1}\\s*(?:/|of|–|—|-|·)\\s*0*${slides.length}`;
    const counter = new RegExp(`^\\s*${count}(?:\\s*[·|:–—-]\\s*(?<title>.{1,60}?))?\\s*$`);
    const shownTag = shown.cloneNode();
    for (const element of page.querySelectorAll("*")) {
      const match = counter.exec(element.textContent ?? "");
      if (!match || element.closest(`[${SLOT}]`)) continue;
      const { title } = match.groups ?? {};
      const dropsTitle = !!title && shownTag.outerHTML.includes(title);
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let read = "";
      let isWritten = false;
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const own = text.nodeValue ?? "";
        let next = own;
        if (dropsTitle) next = new RegExp(count).test(read) ? "" : own.replace(new RegExp(`(${count}).*`), "$1");
        read += own;
        if (!isWritten && /\d/.test(next)) {
          next = next.replace(/\d+/, (digits) => String(number).padStart(digits.startsWith("0") ? digits.length : 0, "0"));
          isWritten = true;
        }
        text.nodeValue = next;
      }
    }
  }
  var isStep = (name) => /(?:^|[_-])(?:frag|step|build|reveal|appear|anim|fade)/i.test(name);
  function finishBuilds(slide) {
    for (const element of slide.querySelectorAll("*")) {
      const { opacity, visibility } = getComputedStyle(element);
      if ((opacity === "0" || visibility === "hidden") && namesOf(element).some(isStep)) pin(element, { transition: "none", opacity: "1", visibility: "visible" });
      const { target, to, count, prefix, suffix } = element.dataset ?? {};
      const goal = target ?? to ?? count;
      const text = element.textContent ?? "";
      const [start = "", ...more] = text.match(/\d+(?:\.\d+)?/g) ?? [];
      const isAtStart = more.length === 0 && (start === "0" || start.startsWith("0.")) && Number(start) === 0;
      if (!goal || !Number(goal) || !isAtStart || element.childElementCount > 0) continue;
      const [before, behind] = text.split(start);
      const decimals = goal.split(".")[1]?.length ?? 0;
      const figure = Number(goal).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      element.textContent = `${prefix ?? before}${figure}${suffix ?? behind}`;
    }
  }
  var attributeName = (key) => `data-${key.replace(/[A-Z]/g, (letter) => `-${letter}`).toLowerCase()}`;
  function askedOfSlide(condition) {
    const named = /\.contains\(\s*(?<quote>["'`])(?<name>[\w-]+)\k<quote>/.exec(condition)?.groups;
    if (named) return `[class~="${named.name}"]`;
    const [, key] = /["']([\w-]+)["'] in /.exec(condition) ?? [];
    if (key) return `[${attributeName(key)}]`;
    const [, name, value] = /dataset\.(\w+)(?:\s*===?\s*["']([\w-]+)["'])?/.exec(condition) ?? [];
    if (!name) return null;
    return value ? `[${attributeName(name)}="${value}"]` : `[${attributeName(name)}]`;
  }
  function followingClasses(script) {
    const TOGGLE = "classList.toggle";
    return script.split(TOGGLE).slice(1).flatMap((after) => {
      const [, name, rest] = /^\(\s*["']([\w-]+)["']\s*,([\s\S]*)/.exec(after) ?? [];
      if (!name || !rest || isState(name)) return [];
      const condition = rest.split(/;|\)\s*\n/)[0].slice(0, 160);
      const slides = askedOfSlide(condition);
      return slides ? [{ name, slides, isInverted: condition.trimStart().startsWith("!") }] : [];
    });
  }
  var isKind = (value) => /^[\w-]*[a-z]{2}[\w-]*$/i.test(value) && !["true", "false", "none"].includes(value) && !isState(value);
  function followSlide(copy, slide, shown) {
    const around2 = [];
    for (let at = copy.parentElement; at; at = at.parentElement) around2.push(at);
    const script = Array.from(document.scripts, ({ textContent }) => textContent).join("\n");
    for (const { name, slides, isInverted } of followingClasses(script)) {
      const isFor = (each) => each.matches(slides) !== isInverted;
      if (around2.some((element) => element.classList.contains(name)) !== isFor(shown) || isFor(slide) === isFor(shown)) continue;
      for (const element of around2) element.classList.toggle(name, isFor(slide));
    }
    for (const { name, value } of [...shown.attributes]) {
      const next = slide.getAttribute(name) ?? "none";
      if (!name.startsWith("data-") || !isKind(value) || !/^[\w-]+$/.test(next)) continue;
      for (const element of around2) {
        for (const own of [...element.attributes]) if (own.name.startsWith("data-") && own.value === value) element.setAttribute(own.name, next);
        const follows = (className2) => {
          if (!className2.endsWith(value)) return false;
          const start = className2.slice(0, -value.length);
          return start === "" || [`${start}"`, `${start}'`, `${start}\``, `${start}$`].some((written2) => script.includes(written2));
        };
        const className = [...element.classList].find(follows);
        if (className) element.classList.replace(className, className.slice(0, -value.length) + next);
      }
    }
  }

  // packages/server-sdk/src/frame/client/print/late-pictures.ts
  var LEAST_SIZE_PX = 30;
  var drawnIn = (root) => [...root.querySelectorAll("img, canvas")];
  var isPicture = (element) => element instanceof HTMLImageElement;
  function ownSize(picture) {
    const probe = picture.cloneNode();
    probe.removeAttribute("alt");
    pin(probe, { "align-self": "start" });
    picture.before(probe);
    const { width, height } = getComputedStyle(probe);
    probe.remove();
    return { width: parseFloat(width), height: parseFloat(height) };
  }
  var LatePictures = class {
    #waiting = [];
    constructor(changes) {
      changes.listen(window, "beforeprint", () => {
        for (const { copy, original } of this.#waiting) if (copy.complete && copy.naturalWidth === 0 && original.src && original.src !== copy.src) copy.src = original.src;
      });
    }
    /** Notes the pictures of a copied slide. The result is to be called once its printed parts show; `beside`: those at the foot. */
    watch(copy, slide, { printed }) {
      const originals = drawnIn(slide);
      const items = drawnIn(copy).map((each, index) => ({ copy: each, original: originals[index], wasSeen: isSeen(each), width: each.offsetWidth, height: each.offsetHeight }));
      const isTakenAway = (part) => {
        for (let at = part; at && at !== slide; at = at.parentElement) if (printed.get(at)?.shows === false) return true;
        return false;
      };
      const area = copy.offsetWidth * copy.offsetHeight;
      return (beside) => {
        const isChart = ({ copy: each, original, width, height }) => !isPicture(each) && original instanceof HTMLCanvasElement && width * height > 0 && width * height < area * 0.8 && isTakenAway(original);
        const charts = items.filter(isChart);
        if (charts.some((chart) => isSeen(chart.copy))) return;
        const pictures = items.filter(({ copy: each, wasSeen }) => isPicture(each) && !wasSeen && isSeen(each) && !beside.some((part) => part.contains(each)));
        const inOrder = items.filter((item) => charts.includes(item) || pictures.includes(item));
        pictures.forEach((item, index) => {
          const { copy: picture, original } = item;
          if (!isPicture(picture) || !isPicture(original) || picture.getAttribute("src")) return;
          const at = inOrder.indexOf(item);
          const [previous, next] = [inOrder[at - 1], inOrder[at + 1]];
          const following = previous && charts.includes(previous) && !(next && pictures.includes(next)) ? previous : void 0;
          const chart = pictures.length === charts.length ? charts[index] : following;
          const size = ownSize(picture);
          const hasSize = size.height > LEAST_SIZE_PX;
          if (!hasSize && !chart) return;
          if (!hasSize && chart) {
            const width = size.width > LEAST_SIZE_PX ? size.width : chart.width;
            pin(picture, { width: `${width}px`, height: `${width * chart.height / chart.width}px`, flex: "none", "object-fit": "contain" });
          }
          this.#waiting.push({ copy: picture, original });
        });
      };
    }
  };

  // packages/server-sdk/src/frame/client/print/slide-fit.ts
  var FAR_MOVE_PX = 100;
  function showsInSlide(part, slide, top, bottom) {
    for (let at = part; at && at !== slide; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (Number(style.opacity || 1) <= 0.4 || style.visibility === "hidden" || style.overflowY !== "visible") return false;
      const isMoved2 = isPlaced(style) || style.transform.startsWith("matrix(") && Math.abs(new DOMMatrix(style.transform).m42) > FAR_MOVE_PX;
      const rect = at.getBoundingClientRect();
      if (isMoved2 && (rect.top > bottom - 1 || rect.bottom < top + 1)) return false;
    }
    return true;
  }
  function contentRects(slide, top, bottom) {
    return [...slide.querySelectorAll("*")].flatMap((part) => {
      const rect = part.getBoundingClientRect();
      if (rect.height <= 0) return [];
      if (part.parentElement === slide && !isPlaced(getComputedStyle(part))) return [rect];
      const reachesOut2 = rect.top < top - 1 || rect.bottom > bottom + 1;
      return reachesOut2 && hasOwnText(part) && !part.closest("[aria-hidden=true]") && showsInSlide(part, slide, top, bottom) ? [rect] : [];
    });
  }
  function setSlideHeight(slide, height) {
    const set = (value) => pin(slide, { height: `${value}px`, "min-height": `${value}px`, "max-height": "none" });
    set(height);
    set(2 * height - Math.max(height, slide.offsetHeight));
  }
  function cutHeight(slide) {
    const cut = [...slide.querySelectorAll("*")].map((part) => ({ part, shown: part.clientHeight, whole: part.scrollHeight })).filter(({ part, shown, whole }) => shown > 60 && whole > shown + 8 && getComputedStyle(part).overflowY !== "visible" && (part.innerText ?? "").trim() !== "");
    if (cut.length === 0) return 0;
    const written2 = slide.style.cssText;
    setSlideHeight(slide, slide.offsetHeight * 1.5);
    const growing2 = cut.filter(({ part, shown }) => part.clientHeight > shown + 4);
    slide.style.cssText = written2;
    return Math.max(0, ...growing2.map(({ shown, whole }) => whole - shown));
  }
  function measureSlide(slide, sheet) {
    const [rect, paper] = [slide.getBoundingClientRect(), sheet.getBoundingClientRect()];
    const { visibility, opacity, overflowY, paddingTop, paddingBottom } = getComputedStyle(slide);
    const content = contentRects(slide, rect.top, rect.bottom);
    const scale = rect.width / slide.offsetWidth || 1;
    const above = Math.max(0, rect.top - Math.min(...content.map(({ top }) => top)));
    const below = /auto|scroll/.test(overflowY) ? (slide.scrollHeight - slide.clientHeight) * scale : Math.max(0, ...content.map(({ bottom }) => bottom - rect.bottom));
    const padding = above > 0 ? parseFloat(paddingTop) + parseFloat(paddingBottom) || 0 : 0;
    const more = above + below + (cutHeight(slide) + padding) * scale;
    const isOnSheet = rect.right > paper.left && rect.left < paper.right && rect.top < paper.bottom && rect.bottom > paper.top && rect.width > 0;
    return {
      height: isOnSheet && visibility !== "hidden" && Number(opacity || 1) > 0.5 ? rect.bottom - Math.min(rect.top, paper.top) + more : null,
      width: Math.max(rect.width, rect.right - paper.left),
      slideHeight: more > 0 ? slide.offsetHeight + more / scale : 0
    };
  }
  function moveOntoSheet(slide, sheet, zoom) {
    const probe = sheet.appendChild(plainBox({ position: "absolute", top: "0", left: "0", width: "100px", height: "1px", zoom: String(zoom) }));
    const corner = probe.getBoundingClientRect();
    probe.remove();
    const scale = corner.width / 100 / zoom || 1;
    const [rect, paper] = [slide.getBoundingClientRect(), sheet.getBoundingClientRect()];
    const missing = (start, length, edge, room) => Math.max(edge, Math.min(start, edge + Math.max(0, room - length))) - start;
    const across = missing(rect.left, rect.width, corner.left, paper.width * scale);
    const down = missing(rect.top, rect.height, corner.top, paper.height * scale);
    if (Math.abs(across) <= 1 && Math.abs(down) <= 1) return;
    const holder = holderOf(slide);
    const holderScale = holder.getBoundingClientRect().width / holder.offsetWidth || 1;
    const { translate } = getComputedStyle(slide);
    const own = translate && translate !== "none" ? translate.split(" ") : [];
    slide.style.translate = [across, down].map((pixels, axis) => `calc(${own[axis] ?? "0px"} + ${pixels / holderScale}px)`).join(" ");
  }

  // packages/server-sdk/src/frame/client/print/slide-guard.ts
  var MOST_ANSWERS = 100;
  var SIZES = ["height", "width", "padding", "margin", "inset", "top", "bottom", "left", "right", "font-size", "gap", "transform", "translate", "scale", "zoom"];
  var isSize = (name) => SIZES.some((size) => name.includes(size));
  var styleFrom = (text) => {
    const { style } = document.createElement("i");
    style.cssText = text;
    return style;
  };
  function takeBackSizes(part, { style: text, wasOnPage, isOnPage, isNew }, ratio) {
    const before = styleFrom(text);
    const isLost = wasOnPage && !isOnPage();
    for (const name of /* @__PURE__ */ new Set([...part.style, ...before])) {
      if (!isSize(name)) continue;
      const [now, was] = [part.style.getPropertyValue(name), before.getPropertyValue(name)];
      if (now === was) continue;
      const change = parseFloat(now) / parseFloat(was);
      const followsWindow = isNew ? Math.abs(change / ratio - 1) < 0.02 : Number.isFinite(change) && change - 1 > (ratio - 1) / 2;
      if (isLost || followsWindow) part.style.setProperty(name, was, before.getPropertyPriority(name));
    }
  }
  function guardSlides(slides, isNew) {
    const windowHeight = innerHeight;
    const around2 = /* @__PURE__ */ new Set();
    const parts = /* @__PURE__ */ new Map();
    for (const slide of slides) {
      let page = slide;
      while (page.tagName !== "BODY" && page.parentElement) {
        around2.add(page);
        page = page.parentElement;
      }
      const paper = page.parentElement ?? page;
      for (const part of slide.querySelectorAll("*")) {
        const isOnPage = () => {
          const { width, height, bottom } = part.getBoundingClientRect();
          return width > 0 && height > 0 && bottom <= paper.getBoundingClientRect().bottom + 8;
        };
        parts.set(part, { style: part.getAttribute("style") ?? "", wasOnPage: isOnPage(), isOnPage, isNew: isNew(slide) });
      }
    }
    let answers = 0;
    const observer = new MutationObserver((records) => {
      if (matchMedia("print").matches) return;
      if (answers === 0) setTimeout(() => answers = 0);
      if (++answers > MOST_ANSWERS) return;
      for (const { target, attributeName: attributeName2, oldValue } of records.reverse()) {
        if (!(target instanceof HTMLElement) || !attributeName2) continue;
        if (around2.has(target)) {
          if (oldValue === null) target.removeAttribute(attributeName2);
          else target.setAttribute(attributeName2, oldValue);
        } else if (attributeName2 === "style" && innerHeight !== windowHeight) {
          const before = parts.get(target);
          if (before) takeBackSizes(target, before, innerHeight / windowHeight);
        }
      }
      observer.takeRecords();
    });
    for (const element of around2) observer.observe(element, { attributeFilter: ["class", "style"], attributeOldValue: true, subtree: slides.some((slide) => slide === element) });
    return () => observer.disconnect();
  }

  // packages/server-sdk/src/frame/client/print/slide-print-parts.ts
  var WITH_SIZE = "img, svg, canvas, video, iframe, object, embed";
  var isNotesName = (name) => /(?:^|[_-])(?:speaker|notes?|script|handout)/i.test(name);
  var areaOf = (element) => {
    const { width, height } = element.getBoundingClientRect();
    return width * height;
  };
  var hasPlace = (element) => isPlaced(getComputedStyle(element));
  function isOneOfMany(element) {
    const names = namesOf(element);
    if (element.matches("li, tr, dt, dd") || names.some(isStep)) return true;
    if (names.some((name) => /print/i.test(name))) return false;
    const [firstClass] = element.classList;
    const stepAttributes = element.getAttributeNames().filter(isStep);
    return childrenOf(element.parentElement).some((other) => other !== element && (firstClass && other.classList.contains(firstClass) || stepAttributes.some((name) => other.hasAttribute(name))));
  }
  function showPrintedParts(slide, original, { printed }) {
    const originals = original.querySelectorAll("*");
    const parts = [...slide.querySelectorAll("*")].flatMap((element, index) => {
      const part = originals[index] && printed.get(originals[index]);
      return part ? [{ element, ...part }] : [];
    });
    const isBackdrop = (element) => hasPlace(element) && areaOf(element) > areaOf(slide) * 0.8 || !hasText(element) && !element.matches(WITH_SIZE) && !element.querySelector(WITH_SIZE);
    const hidden2 = parts.filter(({ shows }) => !shows).map(({ element }) => element);
    const [inPlace, beside] = [[], []];
    for (const { element, shows, styles } of parts) {
      if (!shows || isSeen(element)) continue;
      const written2 = element.style.cssText;
      const { display, opacity } = getComputedStyle(element);
      const stoodOutside = display === "none" || hasPlace(element);
      pin(element, { ...styles, transition: "none" });
      if (opacity === "0" && !isSeen(element)) pin(element, { visibility: "visible" });
      if (!isSeen(element)) {
        element.style.cssText = written2;
        continue;
      }
      const isInRow = element.parentElement === slide || laysOutChildren(getComputedStyle(element.parentElement));
      const replaces = [element.previousElementSibling, element.nextElementSibling].some((next) => hidden2.some((gone) => next?.contains(gone) && !isBackdrop(gone)));
      const belongs = !hasText(element) || getComputedStyle(element).display.startsWith("inline") || beside.some((other) => other.contains(element)) || !namesOf(element).some(isNotesName) && (hasPlace(element) || replaces || isOneOfMany(element));
      (stoodOutside && isInRow && !belongs ? beside : inPlace).push(element);
    }
    const shown = [...inPlace, ...beside];
    for (const { element, shows, styles } of parts) {
      if (shown.includes(element)) continue;
      const isNext = inPlace.some(({ parentElement }) => shows ? parentElement === element.parentElement : !!parentElement?.contains(element));
      const isInside = shown.some((part) => part.contains(element));
      if (isNext && (shows || !isBackdrop(element)) || isInside && !shows) pin(element, styles);
    }
    return beside;
  }
  function placeAtFoot(sheet, parts) {
    const pictures = parts.flatMap((part) => [...part.querySelectorAll(WITH_SIZE)]);
    const sizes = pictures.map((picture) => {
      const { width, height } = getComputedStyle(picture);
      return { width, height };
    });
    pictures.forEach((picture, index) => pin(picture, sizes[index]));
    const foot = plainBox({ position: "absolute", inset: "auto 0 0", padding: "12px 32px", font: "16px/1.4 sans-serif", "text-align": "start" });
    foot.append(...parts);
    for (const part of parts) pin(part, { position: "static", transform: "none", translate: "none", margin: "0", width: "auto", "max-width": "none", height: "auto", "max-height": "none", "font-size": "inherit" });
    for (const part of foot.querySelectorAll("*")) pin(part, { color: "#000", background: "none" });
    pin(foot, { color: "#000", background: "#fff" });
    sheet.append(foot);
    return foot;
  }

  // packages/server-sdk/src/frame/client/print/slide-sheets.ts
  var SPARE_PX = 8;
  var FITS = 0.99;
  function copyPage(show, sheetHeight) {
    const { slides, shown } = show;
    const { body } = document;
    for (const slide of slides) slide.setAttribute(SLOT, "");
    const page = body.cloneNode(true);
    for (const slide of slides) slide.removeAttribute(SLOT);
    copyContents(page, body);
    page.inert = false;
    for (const part of page.querySelectorAll("script, style, link, template")) part.remove();
    for (const button of page.querySelectorAll("button, [role=button], [role=tab], [onclick]")) if (!button.closest(`[${SLOT}]`) && !button.querySelector(`[${SLOT}]`)) pin(button, { visibility: "hidden" });
    replaceStage(page, shown, sheetHeight);
    const copies = [...page.querySelectorAll(`[${SLOT}]`)];
    const slot = copies[slides.indexOf(shown)];
    const holdPlaces = slides.some((slide) => slide !== shown && slide.offsetWidth > 0 && !isPlaced(getComputedStyle(slide)));
    for (const copy of copies) {
      if (copy === slot) continue;
      if (!holdPlaces) copy.remove();
      copy.removeAttribute(SLOT);
      copy.replaceChildren();
      pin(copy, { visibility: "hidden" });
    }
    return { page, slot };
  }
  function makeSheets(show, sheetHeight, scalesFrame) {
    const { slides, shown } = show;
    let { page, slot } = copyPage(show, sheetHeight);
    return slides.map((original, index) => {
      const slide = copyOnShow(original, show);
      copyContents(slide, original);
      slide.setAttribute(SLOT, "");
      slot.replaceWith(slide);
      slot = slide;
      const copy = page.cloneNode(true);
      copyContents(copy, page);
      copyVariables(document.documentElement, copy);
      if (isTouchWebKit()) pin(copy, { "-webkit-text-size-adjust": "100%" });
      const own = copy.querySelector(`[${SLOT}]`);
      if (original !== shown) {
        writeSlideNumber(copy, index + 1, show);
        followSlide(own, original, shown);
      }
      for (const picture of copy.querySelectorAll("img")) picture.loading = "eager";
      const sheet = plainBox({ position: "relative", height: `${sheetHeight}px`, "max-height": "none", overflow: "hidden", contain: "strict", "break-after": "page", "break-inside": "avoid" });
      const frame = scalesFrame ? plainBox({ position: "relative", width: "100%", height: "100%", "transform-origin": "0 0" }) : sheet;
      if (frame !== sheet) sheet.append(frame);
      frame.append(copy);
      return { sheet, frame, page: copy, slide: own };
    });
  }
  function paintSheets(sheets) {
    const { documentElement: root, body } = document;
    const rootStyle = getComputedStyle(root);
    for (const { sheet, page } of sheets) {
      page.style.background = body.style.background;
      for (const name of body.style) if (name.startsWith("background")) page.style.setProperty(name, body.style.getPropertyValue(name));
      sheet.style.background = (paints(rootStyle) ? rootStyle : getComputedStyle(page)).background;
      sheet.style.backgroundAttachment = "scroll";
      if (!paints(rootStyle)) page.style.background = "none";
    }
  }
  function scrollToSlide(slide, shown) {
    let box = holderOf(slide);
    for (let at = shown.parentElement; at && box && at !== document.documentElement; at = at.parentElement, box = box.parentElement) {
      if (!at.scrollLeft && !at.scrollTop) continue;
      const [rect, around2] = [slide.getBoundingClientRect(), box.getBoundingClientRect()];
      box.scrollBy({ left: rect.left - around2.left, top: rect.top - around2.top, behavior: "instant" });
    }
  }
  function fitOnSheet({ sheet, frame, page, slide }, room, foot, sheetHeight, enlargesText) {
    const zoom = zoomOf(page);
    const height = foot ? Math.max(room.height, sheetHeight) + foot.offsetHeight : room.height;
    const fit = Math.min(sheetHeight / height, innerWidth / room.width);
    const isScaled = fit < FITS;
    const letText = enlargesText ? { "-webkit-text-size-adjust": "auto" } : {};
    const ownZoom = isScaled && frame === sheet ? zoom * fit : zoom;
    if (isScaled) {
      if (frame !== sheet) pin(frame, { width: `${100 / fit}%`, height: `${100 / fit}%`, transform: `scale(${fit})` });
      pin(page, { zoom: String(ownZoom), transition: "none", ...letText });
      if (foot) {
        pin(page, { position: "relative", contain: "layout", height: `${sheetHeight / zoom}px`, "min-height": "0", "max-height": "none" });
        pin(foot, { zoom: String(frame === sheet ? fit : 1), ...letText });
      }
    }
    if (isScaled || room.slideHeight > 0) for (let at = slide.parentElement; at; at = at === page ? null : at.parentElement) at.style?.setProperty("overflow", "visible");
    if (room.slideHeight > 0) setSlideHeight(slide, room.slideHeight);
    moveOntoSheet(slide, sheet, ownZoom);
  }
  function layOutSlideSheets(show, sheetHeight, mustFit, changes) {
    const { documentElement: root, body } = document;
    if (zoomOf(root) !== 1) return 0;
    const { slides } = show;
    const onShow = slidesOnShow(slides);
    const now = onShow.length === 1 ? { ...show, shown: onShow[0] } : show;
    const wereLaidOut = new Set(slides.filter((slide) => slide.getClientRects().length > 0));
    const sheets = makeSheets(now, sheetHeight, enlargesZoomedText("auto"));
    const pictures = new LatePictures(changes);
    const stack = plainBox({ width: "100vw" });
    stack.append(...sheets.map(({ sheet }) => sheet));
    const written2 = body.getAttribute("style");
    changes.add(() => {
      stack.remove();
      if (written2 === null) body.removeAttribute("style");
      else body.setAttribute("style", written2);
    });
    pin(body, { position: "absolute", inset: "0 0 auto", height: `${sheetHeight}px`, "clip-path": "inset(50%)", visibility: "hidden" });
    body.before(stack);
    onColorScheme(changes, () => paintSheets(sheets));
    for (const animation of stack.getAnimations?.({ subtree: true }) ?? []) {
      try {
        animation.finish();
      } catch {
      }
    }
    const measured = sheets.map((each, index) => {
      const { slide, frame, sheet } = each;
      const original = slides[index];
      scrollToSlide(slide, now.shown);
      if (original !== now.shown) finishBuilds(slide);
      const placePictures = pictures.watch(slide, original, show);
      const beside = showPrintedParts(slide, original, show);
      placePictures(beside);
      const foot = beside.length > 0 ? placeAtFoot(frame, beside) : null;
      const { display, visibility, opacity } = getComputedStyle(slide);
      pin(slide, { display, visibility, opacity, transition: "none" });
      return { each, foot, room: measureSlide(slide, sheet) };
    });
    const heights = measured.map(({ room }) => room.height);
    if (heights.includes(null)) return 0;
    const longest = Math.max(...heights.map((height) => height ?? 0));
    if (mustFit || longest <= sheetHeight + SPARE_PX) {
      const enlargesText = enlargesZoomedText();
      for (const { each, foot, room } of measured) fitOnSheet(each, room, foot, sheetHeight, enlargesText);
    }
    const isNew = new Set(sheets.filter((_, index) => !wereLaidOut.has(slides[index])).map(({ slide }) => slide));
    changes.add(guardSlides(sheets.map(({ slide }) => slide), (slide) => isNew.has(slide)));
    return Math.ceil(longest);
  }

  // packages/server-sdk/src/frame/client/print/text-size.ts
  function textScaling() {
    const enlarges = enlargesZoomedText();
    return { enlarges, smallest: enlarges ? 0 : smallestTextSize() };
  }
  var sized = /* @__PURE__ */ new WeakSet();
  function leaveTextToBrowser(changes) {
    for (const element of [document.documentElement, ...bodyElements()]) if (!sized.has(element) && getComputedStyle(element).zoom !== "1") changes.force(element, { "-webkit-text-size-adjust": "auto" });
  }
  var TextSizes = class {
    #texts;
    #zoomAround;
    #smallest;
    /**
     * How many times smaller the letters are written so that none is held at the browser's smallest size: the part itself
     * has to be scaled that much less.
     */
    shrunk;
    /** `share`: how much of the part's width shows, which is about what it will be scaled to. */
    constructor(part, changes, smallest, share) {
      this.#zoomAround = part.parentElement ? wholeZoomOf(part.parentElement) : 1;
      this.#smallest = smallest;
      const inside = [...part.querySelectorAll(":not(svg *)")].filter((element) => styleOf(element));
      this.#texts = inside.map((element) => ({ style: styleOf(element), size: parseFloat(getComputedStyle(element).fontSize), follows: element.localName !== "svg" }));
      const held = this.#texts.map(({ size }) => size).filter((size) => smallest > 0 && size * this.#zoomAround * share < smallest + 1);
      this.shrunk = held.length > 0 ? Math.max(1, Math.max(...held) / (smallest - 0.1)) : 1;
      for (const element of [part, ...inside]) sized.add(element);
      changes.add(() => [part, ...inside].forEach((element) => sized.delete(element)));
      for (const element of inside) changes.force(element, { "transition-property": "none" });
      changes.add(() => void part.offsetWidth);
      inside.forEach((element, index) => changes.force(element, { "font-size": `${this.#texts[index].size}px` }));
    }
    /** Writes the sizes for a part at this zoom, all of them times `scale`. */
    write(zoom, scale) {
      const factor = scale * (this.#smallest ? 1 / this.shrunk : this.#zoomAround * zoom);
      for (const { style, size, follows } of this.#texts) style.setProperty("font-size", `${follows ? size * factor : size}px`, "important");
    }
  };
  var BORDERS = ["top", "right", "bottom", "left"].map((side) => `border-${side}-width`);
  var LEAST_LINE = 2;
  function keepTableLines(part, changes) {
    if (!isTouchWebKit() || devicePixelRatio <= LEAST_LINE) return () => void 0;
    const lined = [part, ...part.querySelectorAll(":not(svg *)")].flatMap((element) => {
      const computed = getComputedStyle(element);
      if (!styleOf(element) || computed.borderCollapse !== "collapse" || !computed.display.startsWith("table")) return [];
      const widths = BORDERS.map((name) => [name, parseFloat(computed.getPropertyValue(name))]).filter(([, width]) => width > 0);
      return widths.length ? [{ element, widths }] : [];
    });
    if (lined.length === 0) return () => void 0;
    const thinnest = Math.min(...lined.flatMap(({ widths }) => widths.map(([, width]) => width)));
    return (zoom) => {
      const least = LEAST_LINE / devicePixelRatio;
      if (thinnest * zoom >= least) return;
      const wider = Math.ceil(least / zoom * devicePixelRatio) / devicePixelRatio + 0.01 - thinnest;
      for (const { element } of lined) changes.force(element, { "transition-property": "none" });
      changes.add(() => void part.offsetWidth);
      for (const { element, widths } of lined) changes.force(element, Object.fromEntries(widths.map(([name, width]) => [name, `${width + wider}px`])));
    };
  }

  // packages/server-sdk/src/frame/client/print/wide.ts
  var LEAST_ZOOM = 0.5;
  var MOST_ROUNDS2 = 4;
  var inlineZoom = (element) => styleOf(element)?.zoom ?? "";
  function tableOverhang(box) {
    const rect = box.getBoundingClientRect();
    let most = 0;
    for (const table of box.querySelectorAll("table")) {
      if (isPlaced(getComputedStyle(table)) || !isSeen(table)) continue;
      if (ancestors(table).find((at) => getComputedStyle(at).overflowX !== "visible") !== box) continue;
      const { left, right } = table.getBoundingClientRect();
      if (left < rect.right && right > rect.left) most = Math.max(most, right - rect.right, rect.left - left);
    }
    return most;
  }
  function shownAcross(box) {
    if (scrolls(getComputedStyle(box).overflowX)) return box.clientWidth / box.scrollWidth;
    const { width } = box.getBoundingClientRect();
    return width / (width + tableOverhang(box));
  }
  function cutsIn(box) {
    const cuts = /* @__PURE__ */ new Map();
    for (const part of box.querySelectorAll(":not(svg, svg *)")) {
      const shares = [part.clientWidth / part.scrollWidth, part.clientHeight / part.scrollHeight];
      const isCut2 = part.scrollWidth > part.clientWidth + 2 || part.scrollHeight > part.clientHeight + 2;
      if (part.clientWidth > 0 && isCut2) cuts.set(part, Math.min(...shares));
    }
    return cuts;
  }
  function fixedInRow(box) {
    const { display, flexDirection } = getComputedStyle(box.parentElement);
    return display.endsWith("flex") && flexDirection === "row" ? { "flex-grow": "0", "flex-shrink": "0", "flex-basis": "auto" } : {};
  }
  var zoomed = (box, zoom, width) => ({
    zoom: String(zoom),
    width: `${width / zoom}px`,
    ...fixedInRow(box),
    "max-width": "none",
    "box-sizing": "border-box"
  });
  function fitOneWay(box, way, scaling) {
    const changes = new Changes();
    let share = shownAcross(box);
    const width = box.offsetWidth - ("flex-basis" in fixedInRow(box) ? 0.5 : 0);
    const cutBefore = way === "any" ? null : cutsIn(box);
    const drawLines = keepTableLines(box, changes);
    const texts = way === "written" ? new TextSizes(box, changes, scaling.smallest, share) : null;
    const isRough = way === "left" && scaling.smallest > 0;
    let zoom = Math.min(1, share * (texts?.shrunk ?? 1));
    let textScale = 1;
    for (let round = 1; ; round++) {
      if (scaling.enlarges) changes.force(box, { "-webkit-text-size-adjust": texts ? "100%" : "auto" });
      changes.force(box, zoomed(box, zoom, width));
      drawLines(zoom);
      texts?.write(zoom, textScale);
      const missing = 1 - share;
      share = shownAcross(box);
      zoom *= share;
      if (share < 0.99) {
        if (round < MOST_ROUNDS2 && 1 - share < missing * (isRough ? 0.6 : 1)) continue;
        changes.undo();
        return null;
      }
      if (!cutBefore) return { changes, cuts: 0 };
      const worse = [...cutsIn(box)].flatMap(([part, shown]) => {
        const before = cutBefore.get(part);
        if (before === void 0) return [shown];
        return !isRough && shown < before * 0.95 ? [shown / before] : [];
      });
      const least = Math.min(1, ...worse);
      if (texts && textScale === 1 && least < 1 && least > 0.8) {
        textScale = least;
        continue;
      }
      return { changes, cuts: worse.length };
    }
  }
  function fitToContent(box, scaling) {
    if (scaling.enlarges || scaling.smallest > 0) {
      const left = fitOneWay(box, "left", scaling);
      if (left?.cuts === 0) return left.changes;
      left?.changes.undo();
      const written2 = fitOneWay(box, "written", scaling);
      if (written2 && (written2.cuts === 0 || written2.cuts < (left?.cuts ?? Infinity))) return written2.changes;
      written2?.changes.undo();
    }
    return fitOneWay(box, "any", scaling)?.changes ?? null;
  }
  function keepAtEdge(element, anchor, before, scale, changes) {
    const style = getComputedStyle(element);
    const isRtl = style.direction === "rtl";
    const side = isRtl ? "right" : "left";
    const property = style.position !== "static" && parseFloat(style.getPropertyValue(side)) ? side : `margin-${side}`;
    const missing = () => {
      const rect = anchor.getBoundingClientRect();
      return isRtl ? rect.right * scale - before.right : before.left - rect.left * scale;
    };
    const { top } = anchor.getBoundingClientRect();
    const first = missing();
    const written2 = parseFloat(style.getPropertyValue(property)) || 0;
    if (first <= 1 || element === anchor && first > written2) return;
    const steps = new Changes();
    let at = { value: written2, missing: first };
    let next = written2 + first - 1;
    for (let round = 0; round < 6 && Math.abs(at.missing - 1) >= 1; round++) {
      steps.force(element, { [property]: `${next}px` });
      const now = { value: next, missing: missing() };
      const perPixel = (at.missing - now.missing) / (now.value - at.value);
      next += (now.missing - 1) / (perPixel > 0.1 ? perPixel : 1);
      at = now;
    }
    if (at.missing > -1 && at.missing < first && anchor.getBoundingClientRect().top <= top + 1) changes.absorb(steps);
    else steps.undo();
  }
  var DRAWN = "svg, canvas, img, table";
  var isControl = (part) => part.matches("a, button, input");
  var isScaledOrCut = (part) => !!styleOf(part) && (!!inlineZoom(part) || getComputedStyle(part).overflowX !== "visible" && shownAcross(part) < 1);
  function rowNames(chart, rect) {
    return childrenOf(chart.parentElement).filter((side) => {
      if (side === chart || !styleOf(side)) return false;
      const own = side.getBoundingClientRect();
      const isDrawn = side.matches(DRAWN) || !!side.querySelector(DRAWN);
      if (own.width > rect.width * (isDrawn ? 0.3 : 0.45) || own.height > rect.height * 1.2 || own.top > rect.bottom || own.bottom < rect.top) return false;
      const parts = [side, ...side.querySelectorAll(":not(title, desc, style, script)")];
      if (parts.some((part) => isControl(part) || isScaledOrCut(part))) return false;
      const worded = parts.filter(hasOwnText);
      if (worded.some((part) => (part.textContent ?? "").trim().length > 40)) return false;
      const tops = worded.map((part) => part.getBoundingClientRect().top).filter((top) => top >= rect.top - 9 && top <= rect.bottom);
      return Math.max(...tops) - Math.min(...tops) > rect.height / 2;
    });
  }
  function scaleNames({ element, rect, holdsBack: isCut2 }, chart, chartRect, scales, scaling, changes) {
    const zoom = Number(inlineZoom(chart));
    const texts = scaling.enlarges ? new TextSizes(element, changes, 0, 1) : null;
    const { position, translate } = getComputedStyle(element);
    const isAbsolute2 = position === "absolute";
    if (texts) changes.force(element, { "-webkit-text-size-adjust": "100%" });
    changes.force(element, { ...isAbsolute2 && !isCut2 && { height: heightValue(element, rect.height / scales.page) }, zoom: String(zoom) });
    texts?.write(zoom, 1);
    if (!isAbsolute2) return keepAtEdge(element, chart, chartRect, scales.box, changes);
    const now = element.getBoundingClientRect();
    const isAfter = rect.left > chartRect.left + chartRect.width / 2;
    const across = isAfter ? rect.right - now.right * scales.box : rect.left - now.left * scales.box;
    const down = (chart.getBoundingClientRect().top - now.top) * scales.box + (rect.top - chartRect.top) * zoom;
    const own = translate && translate !== "none" ? translate.split(" ") : [];
    const moved = [across, down].map((pixels, axis) => `calc(${own[axis] ?? "0px"} + ${pixels / scales.page / zoom}px)`);
    changes.force(element, { translate: moved.join(" ") });
  }
  var contentWidth = (element) => Math.max(element.scrollWidth, ...childrenOf(element).map((child) => child.getBoundingClientRect().width));
  function isHeadingOf(strip, scroller) {
    if (inlineZoom(strip) || Math.abs(contentWidth(strip) - scroller.scrollWidth) >= 20) return false;
    const [own, rect] = [strip.getBoundingClientRect(), scroller.getBoundingClientRect()];
    const touches = Math.abs(own.bottom - rect.top) < 20 || Math.abs(own.top - rect.bottom) < 20;
    if (!touches || Math.abs(own.width - rect.width) >= 20 || Math.abs(own.left - rect.left) >= 2) return false;
    return shownAcross(strip) === 1 && rowNames(strip, own).length === 0;
  }
  function scaleHeading(strip, rect, zoom, scales, scaling, changes) {
    const steps = new Changes();
    const texts = scaling.enlarges ? new TextSizes(strip, steps, 0, 1) : null;
    if (texts) steps.force(strip, { "-webkit-text-size-adjust": "100%" });
    steps.force(strip, zoomed(strip, zoom, rect.width / scales.page));
    texts?.write(zoom, 1);
    keepAtEdge(strip, strip, rect, scales.box, steps);
    const spread = () => {
      const leaves = [...strip.querySelectorAll("*")].filter((part) => part.childElementCount === 0).map((part) => part.getBoundingClientRect());
      const shown = leaves.filter(({ width }) => width > 0);
      return (Math.max(...shown.map(({ right }) => right)) - Math.min(...shown.map(({ left }) => left))) / strip.getBoundingClientRect().width;
    };
    const before = spread();
    const observer = new MutationObserver(() => {
      if (Math.abs(spread() - before) > 0.01) steps.undo();
    });
    observer.observe(strip, { attributeFilter: ["style", "width", "x"], childList: true, subtree: true });
    steps.add(() => observer.disconnect());
    changes.add(() => steps.undo());
  }
  var isSidewaysDeck = (box, windowHeight, pageText) => /^(?:x|inline|both)/.test(getComputedStyle(box).scrollSnapType) && snappingSlides(box, windowHeight, pageText).length > 0 && roomFor(box) !== null;
  function fitWideContent(changes, windowHeight, pageText, scaling) {
    const strips = bodyElements().filter((element) => styleOf(element) && cutsOff(getComputedStyle(element).overflowX) && contentWidth(element) > element.clientWidth + 1);
    for (const box of bodyElements()) {
      if (box.clientWidth >= box.scrollWidth || !styleOf(box) || inlineZoom(box) || getComputedStyle(box).overflowX === "visible") continue;
      const share = shownAcross(box);
      if (!(share < 1 && share > LEAST_ZOOM) || isSidewaysDeck(box, windowHeight, pageText)) continue;
      const bare = new Changes();
      bare.force(box, { "scrollbar-width": "none" });
      const chartRect = box.getBoundingClientRect();
      const names = rowNames(box, chartRect).map((element) => ({ element, rect: element.getBoundingClientRect(), holdsBack: holdsBack(element) }));
      bare.undo();
      const rect = box.getBoundingClientRect();
      const headings = strips.filter((strip) => strip !== box && isHeadingOf(strip, box)).map((strip) => ({ strip, rect: strip.getBoundingClientRect() }));
      const page = rect.width / box.offsetWidth;
      const tallest = () => Math.max(...childrenOf(box).map((child) => child.getBoundingClientRect().height));
      const tallBefore = tallest();
      const hasTable = box.localName === "table" || tableOverhang(box) > 1;
      const fit = fitToContent(box, hasTable ? scaling : { ...scaling, smallest: 0 });
      if (!fit) continue;
      changes.absorb(fit);
      const zoom = Number(inlineZoom(box));
      const scales = { box: rect.width / box.getBoundingClientRect().width < (1 + zoom) / 2 ? zoom : 1, page };
      keepAtEdge(box, box, rect, scales.box, changes);
      for (const heading of headings) scaleHeading(heading.strip, heading.rect, zoom, scales, scaling, changes);
      if (tallest() < tallBefore * (0.5 + 0.5 / zoom)) for (const each of names) scaleNames(each, box, chartRect, scales, scaling, changes);
    }
  }

  // packages/server-sdk/src/frame/client/print/layout.ts
  var LONGEST_WITH_LISTS = 48e4;
  var PaperLayout = class {
    #records;
    #changes = new Changes();
    /** What is made anew each time the page is laid out. */
    #shadow = new Changes();
    #animations = new Changes();
    #scaledToFit = new Changes();
    #columns = new TextColumns();
    #panels;
    #lists;
    /** Set before the page is laid out. */
    paper = { isPlain: false, height: 0 };
    /** The size of the window that the page was shown in; its height, and the width of the last layout. */
    #windowHeight = 0;
    #width = 0;
    #scaling = { enlarges: false, smallest: 0 };
    /** Elements that do not show from behind. */
    #withBack = [];
    #mains = /* @__PURE__ */ new Set();
    #opened = /* @__PURE__ */ new Set();
    #slides = /* @__PURE__ */ new Set();
    /** The lists found when the layout began. Null: they stay closed for now. */
    #found = null;
    /** The height that the print was given. */
    #given = Infinity;
    #endScrollBack = () => {
    };
    constructor(records) {
      this.#records = records;
      const { Observer } = records;
      this.#panels = new FoldedPanels(Observer, () => {
        if (innerWidth === this.#width) this.refit();
      });
      this.#lists = new OpenLists(this.#changes, this.#panels, Observer);
    }
    get windowHeight() {
      return this.#windowHeight;
    }
    /** Something that holds until the page is put back. */
    get changes() {
      return this.#changes;
    }
    /**
     * Notes how the page is, and changes what holds for the whole print. `sayOver` tells the page that the print is over,
     * once it is as it was. `keepsColors`: it is printed in exactly the colours it has.
     */
    prepare(keepsColors, sayOver) {
      const { history, lightLines, places, grids, transitions } = this.#records;
      const changes = this.#changes;
      this.#records.hold(true);
      const restoreTexts = keepStyleTexts(documentAndShadows);
      changes.add(restoreTexts);
      if (isWebKit()) {
        const observer = new MutationObserver(() => void document.body?.offsetHeight);
        observer.observe(document, { attributes: true, characterData: true, childList: true, subtree: true });
        changes.add(() => observer.disconnect());
      }
      transitions.startPass();
      this.#windowHeight = innerHeight;
      this.#scaling = textScaling();
      this.#endScrollBack();
      this.#noteMains();
      const release = places.hold();
      changes.add(() => this.#endScrollBack = places.restore(() => grids.refresh(true), release));
      changes.add(sayOver);
      changes.add(restoreTexts);
      const { style, offsetHeight } = document.documentElement;
      const fillsWindow = Math.abs(offsetHeight - this.#windowHeight) <= 1;
      const written2 = { "scrollbar-width": "none", ...keepsColors && { "print-color-adjust": "exact" }, ...fillsWindow && { height: `${this.#windowHeight}px` } };
      for (const [name, value] of Object.entries(written2)) {
        const before = style.getPropertyValue(name);
        changes.add(() => style.setProperty(name, before));
        style.setProperty(name, value);
      }
      transitions.settle();
      tried(() => this.#withBack = revealUnseen(changes, history));
      changes.add(() => this.#animations.undo());
      changes.add(() => this.#columns.fold());
      lightLines.darkenOnPaper(changes);
      repaintForSafari(changes, transitions);
      const medium = matchMedia("print");
      changes.listen(medium, "change", () => {
        if (medium.matches) this.refit();
      });
    }
    /** Lays the page out for the first time, and tells it that it is printed. */
    begin() {
      const { paper } = this;
      this.#noteMains();
      const lists = paper.isPlain ? findLists() : null;
      if (paper.isPlain) fitPageWidth(this.#changes, paper.height, this.#scaling.enlarges, (changes) => this.#read("print", changes));
      this.lay();
      this.#columns.fold();
      dispatchEvent(new Event("beforeprint"));
      this.#columns.unfold(/* @__PURE__ */ new Set(), false);
      this.#found = lists;
    }
    /** Lays the page out as it is now. It may have changed since the last time, or load more. */
    lay() {
      const changes = this.#changes;
      const { grids } = this.#records;
      const windowHeight = this.#windowHeight;
      this.#lists.close();
      this.#width = innerWidth;
      this.#panels.look();
      this.#read("print", changes);
      this.#columns.unfold(this.#mains, true);
      this.#animations.undo();
      tried(() => settleAnimations(this.#withBack, this.#animations));
      readShadowRules(windowHeight, this.#shadow);
      if (this.#scaling.enlarges) leaveTextToBrowser(changes);
      if (this.paper.isPlain) {
        const letters = document.body.innerText.length;
        fitWideContent(changes, windowHeight, letters, this.#scaling);
        layOutDecks(changes, windowHeight, letters, this.#slides);
      }
      growMainScrollers(this.#mains, changes, windowHeight, this.#panels);
      this.#open(changes, this.#opened);
      growMainScrollers(this.#mains, changes, windowHeight, this.#panels);
      grids.refresh();
      if (!this.#found) return;
      this.#lists.grow(this.#found, windowHeight, LONGEST_WITH_LISTS);
      this.#lists.watchRefills();
    }
    /** The page draws charts at the size they have now. */
    get isChartDue() {
      return this.#lists.isChartDue;
    }
    /** Cuts the page into sheets once it has settled. `isLate`: it has not, but there is no more time. */
    cut(isLate) {
      const { height: paper, isPlain } = this.paper;
      const changes = this.#changes;
      this.#lists.stopWatching();
      const cuts = new Changes();
      const cut = () => layOutSheets(cuts, this.#slides, this.#lists.grown, { longest: isPlain ? LONGEST_SHEET : Infinity, paper });
      let sheets = cut();
      if (this.#panels.any && (sheets.sheet < sheets.height || isLate || this.#panels.areMoving)) {
        cuts.undo();
        this.#panels.letGo();
        this.#open(changes, this.#opened);
        sheets = cut();
      }
      changes.absorb(cuts);
      if (isPlain && sheets.sheet === sheets.height) sheets = fitDrawnSheets(sheets.height, changes) ?? sheets;
      const openHeight = this.#panels.heightOnceOpen(changes, (trial) => this.#open(trial, /* @__PURE__ */ new Set()));
      const endsWithin = [askedSheetHeight(paper), paper].find((height) => sheets.height > height && endsBefore(height));
      const hasRoundedWidth = document.documentElement.getBoundingClientRect().width % 1 !== 0;
      const isMarginless = this.paper.isPlain && this.paper.isMarginless;
      const size = sizeOnPaper({ ...sheets, paper, isPlain, isMarginless, endsWithin, openHeight, hasRoundedWidth });
      this.#lists.holdHeights(hasRoundedWidth ? SPARE_ROOM : 1);
      return size;
    }
    /**
     * Lays a deck out with each slide on a sheet of this height, or of up to `longest` when a slide needs more. The result:
     * the height of a sheet, or 0 when the deck can not be shown this way.
     */
    laySlides(show, height, longest) {
      const steps = new Changes();
      this.#animations.undo();
      const drawsItself = document.querySelector("canvas") === null;
      const sayResize = () => void dispatchEvent(new Event("resize"));
      if (drawsItself) steps.add(sayResize);
      this.#read("screen", steps, height);
      steps.force(document.documentElement, { "print-color-adjust": "exact", display: "block", margin: "0", padding: "0", border: "0" });
      if (drawsItself) sayResize();
      steps.sheet(`html{font-size:${getComputedStyle(document.documentElement).fontSize}!important}`);
      const now = show.slides.every((slide) => slide.isConnected) ? show : findSlideshow();
      let needed = 0;
      tried(() => {
        if (now) needed = layOutSlideSheets(now, height, height >= longest, steps);
      });
      const isTooLong = needed > height + 8 && height < longest;
      if (needed > 0 && !isTooLong) {
        this.#changes.absorb(steps);
        return height;
      }
      steps.undo();
      if (needed === 0) return 0;
      const next = Math.min(needed, longest);
      return this.laySlides(show, next, next);
    }
    /** What `ask` says with the page's rules read as on the screen. */
    onScreen(ask) {
      const trial = new Changes();
      this.#read("screen", trial);
      try {
        return ask();
      } finally {
        trial.undo();
      }
    }
    /** The print has got this height, and the frame with it. */
    give(height) {
      this.#given = height;
      this.refit();
    }
    /** The page may have another width: panels may have opened, and the page may be longer than its print. */
    refit() {
      if (this.#panels.look()) this.#open(this.#changes, this.#opened);
      if (!this.#scaledToFit.any && !this.#panels.someOpen) return;
      this.#scaledToFit.undo();
      const { documentElement: root, body } = document;
      const top = body.getBoundingClientRect().top + scrollY;
      const height = Math.max(root.scrollHeight - top, body.scrollHeight);
      const room = Math.max(this.#given, innerHeight) - top;
      if (height > room + 1) this.#scaledToFit.force(body, { transform: `scale(${Math.min(1, room / height)})`, "transform-origin": "0 0", "transition-property": "none" });
    }
    /** Puts the page back as it was. */
    undo() {
      this.#given = Infinity;
      this.#scaledToFit.undo();
      this.#lists.reset();
      this.#shadow.undo();
      this.#panels.letGo();
      this.#changes.undo();
      this.#found = null;
      for (const set of [this.#mains, this.#opened, this.#slides]) set.clear();
      this.#records.hold(false);
    }
    #noteMains() {
      for (const box of mainScrollers(this.#windowHeight)) this.#mains.add(box);
    }
    #open(changes, opened) {
      openScrollers(changes, opened, (box) => this.#lists.isHeld(box));
    }
    #read(medium, changes, height = this.#windowHeight) {
      const reading = { height, medium, ...this.paper.isPlain && { colors: this.paper.colors } };
      readRules(document, reading, changes);
      this.#records.transitions.settle();
      this.#records.grids.refresh();
    }
  };

  // packages/server-sdk/src/frame/client/print.ts
  var LOOK_MS = 250;
  var SETTLE_LIMIT_MS = 5e4;
  var PLAIN_SETTLE_LIMIT_MS = 2300;
  var isDarkSystem = () => matchMedia("(prefers-color-scheme: dark)").matches;
  var hasLoadingPictures = () => [...document.images].some((image) => !image.complete);
  var PagePrint = class {
    #send;
    #records;
    #layout;
    #timer;
    /** What `afterprint` says (its `detail`): whether the sheets went to the print dialog. */
    #sentToPrint = false;
    /** The deck, until its slides are laid out. */
    #slideshow = null;
    constructor({ send, ...records }) {
      this.#send = send;
      this.#records = records;
      this.#layout = new PaperLayout(records);
    }
    start(request, isPlain) {
      this.#putBack(false);
      const { drawings, transitions } = this.#records;
      if (isPlain && drawings.canvases.length > 0) {
        drawings.keep(false);
        this.#send({ __frame_print_ready: true, request, h: 0, page: 0 });
        return;
      }
      const layout = this.#layout;
      const keepsColors = !isPlain || !(printColorsText() || hasFadesSafariSpoils());
      layout.prepare(keepsColors, () => {
        if (this.#slideshow) dispatchEvent(new Event("beforeprint"));
        dispatchEvent(new CustomEvent("afterprint", { detail: this.#sentToPrint }));
      });
      const { body, documentElement: root } = document;
      const wasInert = body.inert;
      const letGo = () => void (body.inert = wasInert);
      body.inert = true;
      layout.changes.add(letGo);
      const { theme } = root.dataset;
      layout.paper = { isPlain: false, height: PAPER_HEIGHT.portrait };
      if (isPlain) {
        const colors = askForLight(layout.changes);
        this.#slideshow = chooseSlideshow({ height: layout.windowHeight, medium: "print", colors }, (animation) => transitions.isSlow(animation));
        const wish = paperWish();
        const isLandscape = this.#slideshow !== null || wish.landscape;
        layout.paper = { isPlain, colors, height: isLandscape ? PAPER_HEIGHT.landscape : PAPER_HEIGHT.portrait, isMarginless: wish.marginless };
        this.#send({ __frame_print_ready: true, request, narrow: true, ...isLandscape && { landscape: true } });
      }
      const hasLeftDark = keepsColors && theme !== root.dataset.theme && (theme === "dark" || isDarkSystem());
      const isBusy = () => document.querySelector("[aria-busy=true]") !== null || hasLeftDark && backToDark(theme === "dark");
      const giveUpAt = performance.now() + (isPlain ? PLAIN_SETTLE_LIMIT_MS : SETTLE_LIMIT_MS);
      const isLate = () => performance.now() >= giveUpAt;
      const answer = (size) => {
        clearInterval(this.#timer);
        this.#timer = setTimeout(() => {
          letGo();
          this.#send({ __frame_print_ready: true, request, ...size });
          layout.give(size.h);
          this.#sentToPrint = true;
          layout.changes.listen(window, "pointerdown", () => this.#putBack(true), { capture: true });
        }, LOOK_MS);
      };
      const answerWithSlides = (show) => {
        const page = layout.laySlides(show, Math.min(layout.windowHeight, PAPER_HEIGHT.landscape), LONGEST_SHEET);
        this.#slideshow = null;
        if (page === 0) return false;
        clearInterval(this.#timer);
        const size = { h: root.scrollHeight, page, ...layout.paper.isPlain && layout.paper.isMarginless && { bleed: true } };
        dispatchEvent(new Event("beforeprint"));
        const answerOnceLoaded = () => {
          if (hasLoadingPictures() && !isLate()) this.#timer = setTimeout(answerOnceLoaded, LOOK_MS);
          else answer(size);
        };
        answerOnceLoaded();
        return true;
      };
      let hasBegun = !isPlain;
      let lastHeight = -1;
      const look = () => {
        if (this.#slideshow) {
          if (layout.onScreen(isBusy) && !isLate()) return;
          if (answerWithSlides(this.#slideshow)) return;
        }
        if (!hasBegun) {
          hasBegun = true;
          layout.begin();
          return;
        }
        layout.lay();
        const height = isBusy() ? -1 : root.scrollHeight;
        const isStill = height !== -1 && height === lastHeight && !layout.isChartDue;
        lastHeight = height;
        if (!isStill && !isLate()) return;
        const size = layout.cut(isLate());
        if (isPlain && keepsColors) paintGround(size.h, layout.changes);
        answer(size);
      };
      if (!isPlain) layout.begin();
      this.#timer = setInterval(look, LOOK_MS);
    }
    /** The print is over. */
    end(hasPrinted) {
      this.#putBack(hasPrinted);
      this.#records.drawings.end();
    }
    #putBack(hasPrinted) {
      clearInterval(this.#timer);
      this.#sentToPrint = hasPrinted;
      this.#layout.undo();
      this.#slideshow = null;
    }
  };
  var w = window;
  w.__openArtifactsPrint?.((env) => {
    const print = new PagePrint(env);
    return (message) => {
      if (message.__frame_print_done === true) print.end(message.printed === true);
      else if (typeof message.request === "string") print.start(message.request, message.plain === true);
    };
  });
})();
