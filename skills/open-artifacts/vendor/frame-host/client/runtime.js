"use strict";
(() => {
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
      media: [13e4, "upstream_error", ACKED_MS]
    };
    const PREFIX = { media: "g", mcp: "c", sample: "a", downloads: "d", assets: "e", permissions: "p", user: "u", artifact: "s", room: "r", comments: "k", db: "b", embed: "m" };
    const ACTIVATED = { "permissions.request": true, "sample.request": true, "sample.manage": true, "room.sendToAgentSession": true };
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
        w.__openArtifactsShellInit = { hostKeys: packet.hostKeys, hostVisible: packet.hostVisible };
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
        if (isRecord(packet.embed) && packet.embed.embedded === true) startEmbedded(packet.embed.input);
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
        set: (data) => dbCall("set", { path: full, data: clone(data) }).then(() => {
        }),
        update: (data) => dbCall("update", { path: full, data: clone(data) }).then(() => {
        }),
        delete: () => dbCall("delete", { path: full }).then(() => {
        }),
        acquire: (opts) => {
          const o = opts || {};
          return dbCall("acquire", { path: full, options: { holder: o.holder || holderId(), ttlMs: o.ttlMs === void 0 ? 3e4 : o.ttlMs, data: o.data } });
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
    function query(path, spec) {
      return {
        where: (field, op, value) => {
          if (OPS.indexOf(op) < 0) throw new TypeError(`where(): unknown operator ${op}`);
          return query(path, { ...spec, where: (spec.where || []).concat([{ field: String(field), op, value: clone(value) }]) });
        },
        orderBy: (field, dir) => {
          if (spec.orderBy) throw new TypeError("One orderBy() per query.");
          return query(path, { ...spec, orderBy: { field: String(field), dir: dir === "desc" ? "desc" : "asc" } });
        },
        limit: (n) => {
          if (!Number.isInteger(n) || n < 1 || n > 1e3) throw new TypeError("limit() takes 1 to 1000.");
          return query(path, { ...spec, limit: n });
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
      const collection = Object.assign(query(full, {}), { id: segs[segs.length - 1], path: full });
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
        add: (data) => dbCall("add", { path: full, data: clone(data) }).then((r) => docRef(r.path))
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
      profiles: (ids) => call("user", "profiles", { ids: Array.isArray(ids) ? ids : [ids] }).catch(() => ({})),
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
      return { path: cssPath(el), x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    }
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
    function anchorElement(anchor) {
      if (!isRecord(anchor) || typeof anchor.path !== "string") return null;
      try {
        return anchor.path ? document.querySelector(anchor.path) : document.body;
      } catch {
        return null;
      }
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
      return fallbackOn;
    }
    function fallbackPoint(anchor) {
      if (!isRecord(anchor)) return null;
      let el = null;
      try {
        el = anchor.path ? document.querySelector(String(anchor.path)) : document.documentElement;
      } catch {
        el = null;
      }
      if (!el) return null;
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
        placeObserver = new MutationObserver(onPlaceMove);
        placeObserver.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      } else if (!on && placeObserver) {
        placeObserver.disconnect();
        placeObserver = null;
      }
    }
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
      if (!hoverBox) {
        hoverBox = document.createElement("div");
        hoverBox.setAttribute("aria-hidden", "true");
        Object.assign(hoverBox.style, {
          position: "fixed",
          zIndex: "2147483647",
          pointerEvents: "none",
          boxSizing: "border-box",
          border: "2px solid rgba(245, 158, 11, 0.8)",
          borderRadius: "2px"
        });
        document.documentElement.append(hoverBox);
      }
      const r = el.getBoundingClientRect();
      Object.assign(hoverBox.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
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
    function composeAt(el, x, y) {
      fallbackLeave();
      const anchor = anchorFor(el, { clientX: x, clientY: y });
      call("comments", "compose", { anchor, at: { x, y }, label: labelFor(el), click: true, ...withPlace(placeOf(el)) }).then((r) => {
        if (!fallbackOn) return;
        if (r.opened) fallbackDraft = anchor;
        queuePlaced();
      }).catch(() => {
      });
    }
    function fallbackClick(ev) {
      const el = fallbackTarget(ev);
      if (!fallbackOn || el?.closest("[data-comment-pass]")) return;
      ev.preventDefault();
      ev.stopPropagation();
      composeAt(el, ev.clientX, ev.clientY);
    }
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
      const r = el.getBoundingClientRect();
      if (r.top >= innerHeight || r.left >= innerWidth || r.bottom <= 0 || r.right <= 0) el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      const box = el.getBoundingClientRect();
      const middle = (start, end, limit) => (Math.max(start, 0) + Math.min(end, limit)) / 2;
      composeAt(el, middle(box.left, box.right, innerWidth), middle(box.top, box.bottom, innerHeight));
    }
    function commentFocus(ev) {
      const el = fallbackTarget(ev);
      if (!el || !commentStops.has(el)) return;
      if (ev.type === "focusout") return fallbackLeave();
      hoverTarget = el;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(paintHover);
    }
    function setFallback(on) {
      if (on === fallbackOn) {
        if (cursorStyle) cursorStyle.textContent = cursorRules();
        return;
      }
      fallbackOn = on;
      if (on) {
        document.addEventListener("click", fallbackClick, true);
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
        document.removeEventListener("click", fallbackClick, true);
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
        watchLayout(false);
        fallbackDraft = null;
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
        } else if (d.state === false) fallbackDraft = null;
        const state = typeof d.state === "boolean" ? d.state : null;
        if (cb && typeof cb.composing === "function") safely(() => cb.composing?.(state));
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
      try {
        const el = t.anchor.path ? document.querySelector(String(t.anchor.path)) : null;
        el?.scrollIntoView({ block: "center", inline: "nearest" });
      } catch {
      }
      queuePlaced(true);
    }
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
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && commentsMode && !ev.defaultPrevented) post({ __frame_escape: true });
    });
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
    const EMBED_HELLO_MS = 2e4;
    const EMBED_HEIGHT = 480;
    const EMBED_HEIGHT_MIN = 40;
    const EMBED_HEIGHT_MAX = 2e4;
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
      too_many: `This page already shows ${EMBED_MAX} artifacts, the most it can.`,
      element: "This element cannot hold an artifact.",
      bad_call: "The artifact to show here was not named correctly.",
      timeout: "The artifact did not start in time.",
      unsupported: "This kind of embed does not run here."
    };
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
    let embedInput = null;
    let embedInputGen = 0;
    const inputListeners = /* @__PURE__ */ new Set();
    let fitting = false;
    let sizing = false;
    let measureCard = false;
    let sizeObserver = null;
    let sizeFrame = 0;
    let sizeOnLoad = false;
    let sizeSent;
    function setInput(value) {
      const text = jsonText(value === void 0 ? null : value, Infinity);
      const next = text === null ? null : JSON.parse(text);
      if (sameData(embedInput, next)) return;
      embedInput = next;
      embedInputGen++;
      for (const fn of [...inputListeners]) if (inputListeners.has(fn)) hear("onInput", fn, clone(next));
      followHeight();
    }
    function startEmbedded(input) {
      embedded = true;
      setInput(input);
      followHeight();
    }
    function onEmbedInput(input) {
      if (embedded) setInput(input);
    }
    function followHeight() {
      const on = measureCard || embedded && (embedInput === null || fitting);
      if (on === sizing) return;
      sizing = on;
      if (on) {
        if (typeof ResizeObserver === "function") {
          sizeObserver ||= new ResizeObserver(queueHeight);
          sizeObserver.observe(document.documentElement);
        }
        if (document.readyState === "complete") queueHeight();
        else if (!sizeOnLoad) {
          sizeOnLoad = true;
          window.addEventListener("load", queueHeight, { once: true });
        }
        return;
      }
      sizeObserver?.disconnect();
      if (typeof sizeSent === "number") {
        sizeSent = null;
        post({ __frame_embed_size: true, height: null });
      }
    }
    function queueHeight() {
      if (sizing && !sizeFrame) sizeFrame = requestAnimationFrame(sendHeight);
    }
    function sendHeight() {
      sizeFrame = 0;
      if (!sizing) return;
      const measured = Math.ceil(document.documentElement.getBoundingClientRect().height);
      if (!Number.isFinite(measured)) return;
      const height = Math.min(EMBED_SIZE_MAX, Math.max(0, measured));
      if (typeof sizeSent === "number" && Math.abs(height - sizeSent) < 1) return;
      sizeSent = height;
      post({ __frame_embed_size: true, height });
    }
    const embedRoots = /* @__PURE__ */ new WeakMap();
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
      if (raw.tool !== void 0 && raw.tool !== null) {
        if (raw.tool !== "render_artifact") return "unsupported";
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
    function setStatus(e, status, reason) {
      if (e.status === status && e.reason === reason) return;
      e.status = status;
      e.reason = reason;
      const state = Object.freeze(reason === void 0 ? { status } : { status, reason });
      for (const fn of [...e.statusFns]) if (e.statusFns.has(fn)) hear("onStatus", fn, state);
    }
    function showChildren(e, notice) {
      if (!e.root) return;
      const nodes = [];
      if (notice !== void 0) {
        const line = embedNode("div", "notice", notice);
        line.setAttribute("data-scheme", e.scheme);
        nodes.push(embedNode("style", void 0, EMBED_CSS), line);
      }
      nodes.push(document.createElement("slot"));
      e.root.replaceChildren(...nodes);
    }
    const frameHeight = (height) => height === null ? EMBED_HEIGHT : Math.min(EMBED_HEIGHT_MAX, Math.max(EMBED_HEIGHT_MIN, height));
    function drawFrame(e, target) {
      const kind = kindOf(target.type);
      const box = embedNode("div", "box");
      box.setAttribute("data-scheme", e.scheme);
      const frame = embedNode("iframe");
      frame.setAttribute("part", "artifact-frame");
      frame.setAttribute("title", target.title || kind);
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.setAttribute("src", target.url);
      frame.style.height = `${frameHeight(e.height)}px`;
      const open = openButton(e);
      const foot = embedNode("div", "foot");
      foot.append(embedNode("span", "kind", kind), embedNode("span", "title", target.title), open);
      box.append(frame, foot);
      e.root.replaceChildren(embedNode("style", void 0, EMBED_CSS), box);
      e.box = box;
      e.frame = frame;
      embedFrames.add(e);
      if (!embedListening) {
        embedListening = true;
        window.addEventListener("message", onEmbedMessage);
      }
    }
    function drawPlaceholder(e, key) {
      const box = embedNode("div", "box");
      box.setAttribute("data-overlay", "");
      box.setAttribute("data-scheme", e.scheme);
      const spacer = embedNode("div", "spacer");
      spacer.style.height = `${frameHeight(e.height)}px`;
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
        e.height = d.height;
        if (e.spacer) e.spacer.style.height = `${frameHeight(e.height)}px`;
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
      e.frame = null;
      e.box = null;
      e.spacer = null;
      e.missing = null;
      embedFrames.delete(e);
      if (!embedFrames.size && embedListening) {
        embedListening = false;
        window.removeEventListener("message", onEmbedMessage);
      }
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
    function settle(e, status, reason) {
      dropFrame(e);
      dropOverlay(e);
      embedSlots.delete(e);
      e.target = null;
      e.shown = null;
      e.scheme = schemeOf(e);
      showChildren(e, status === "blocked" ? Object.hasOwn(EMBED_NOTICES, reason) ? EMBED_NOTICES[reason] : EMBED_NOTICE : void 0);
      setStatus(e, status, reason);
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
          e.height = d.height;
          e.frame.style.height = `${frameHeight(e.height)}px`;
        } else if (kind === "embed_emit") {
          const text = jsonText(d.data, Infinity);
          if (text === null) return;
          for (const fn of [...e.messageFns]) if (e.messageFns.has(fn)) hear("onMessage", fn, JSON.parse(text));
        }
        return;
      }
    }
    async function applyEmbed(e, raw) {
      if (e.removed || !e.root) return;
      const gen = ++e.gen;
      const next = embedCallOf(raw);
      if (typeof next === "string") {
        e.call = null;
        return settle(e, "blocked", next);
      }
      const shown = e.shown;
      e.call = next;
      if ((e.target || e.key) && shown && shown.link === next.link && shown.editable === next.editable) {
        e.shown = next;
        const scheme = schemeOf(e);
        if (scheme !== e.scheme) {
          e.scheme = scheme;
          e.box?.setAttribute("data-scheme", scheme);
          e.missing?.line.setAttribute("data-scheme", scheme);
          if ((e.status === "live" || e.missing) && e.target) sayHello(e);
        }
        if (e.key) showOverlay(e);
        else if (shown.inputText !== next.inputText && (e.status === "live" || e.missing)) sendInput(e);
        return;
      }
      await whenInit();
      if (gen !== e.gen) return;
      if (embedded) return settle(e, "blocked", "nested");
      if (!embedSlots.has(e)) {
        if (embedSlots.size >= EMBED_MAX) return settle(e, "blocked", "too_many");
        embedSlots.add(e);
      }
      dropOverlay(e);
      if (!e.box) e.root.replaceChildren();
      let answer;
      try {
        answer = await call("embed", "resolve", { link: next.link, editable: next.editable }, "EmbedError");
      } catch (error) {
        if (gen !== e.gen) return;
        const code = isRecord(error) && typeof error.code === "string" && error.code ? error.code : "upstream_error";
        if (code === "unsupported" || code === "snapshot") return settle(e, "fallback", code);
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
      e.height = null;
      if (key) drawPlaceholder(e, key);
      else drawFrame(e, target);
      setStatus(e, "loading");
      awaitHello(e);
    }
    function removeEmbed(e) {
      if (e.removed) return;
      e.removed = true;
      e.gen++;
      dropFrame(e);
      dropOverlay(e);
      embedSlots.delete(e);
      e.target = null;
      e.shown = null;
      e.statusFns.clear();
      e.messageFns.clear();
      const held = e.el ? embedRoots.get(e.el) : void 0;
      if (held && held.embed === e) {
        held.embed = null;
        held.root.replaceChildren(document.createElement("slot"));
      }
      e.status = "fallback";
      e.reason = "removed";
    }
    function listenTo(set, fn, name) {
      if (typeof fn !== "function") throw embedFail(`${name}(listener) takes a function.`);
      set.add(fn);
      return () => void set.delete(fn);
    }
    function viewOf(e) {
      return Object.freeze({
        get status() {
          return e.status;
        },
        get reason() {
          return e.reason;
        },
        update: (next) => applyEmbed(e, next),
        remove: () => removeEmbed(e),
        onStatus: (fn) => listenTo(e.statusFns, fn, "onStatus"),
        onMessage: (fn) => listenTo(e.messageFns, fn, "onMessage")
      });
    }
    async function renderEmbed(el, raw) {
      const e = {
        el: null,
        root: null,
        status: "loading",
        reason: void 0,
        gen: 0,
        removed: false,
        call: null,
        shown: null,
        target: null,
        frame: null,
        box: null,
        key: null,
        spacer: null,
        sentShow: "",
        sentPlace: "",
        scheme: "light",
        height: null,
        missing: null,
        timer: null,
        watch: null,
        statusFns: /* @__PURE__ */ new Set(),
        messageFns: /* @__PURE__ */ new Set()
      };
      const view = viewOf(e);
      if (typeof Element !== "function" || !(el instanceof Element)) {
        setStatus(e, "blocked", "element");
        return view;
      }
      e.el = el;
      let held = embedRoots.get(el);
      if (held?.embed) removeEmbed(held.embed);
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
      await applyEmbed(e, raw);
      return view;
    }
    const embed = {
      render: renderEmbed,
      get embedded() {
        return embedded;
      },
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
      fit(on) {
        if (typeof on !== "boolean") throw embedFail("fit(on) takes true or false.");
        fitting = on;
        followHeight();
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
    const namespaces = { db, artifact: self, assets, downloads, user, permissions, room, comments, network, embed, media };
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
