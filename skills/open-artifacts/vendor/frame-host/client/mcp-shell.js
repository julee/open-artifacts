"use strict";
(() => {
  // packages/server-sdk/src/frame/client/mcp-shell.ts
  (() => {
    "use strict";
    const register = window.__openArtifactsMcpShell;
    if (typeof register !== "function") return;
    const WATCH_MIN_MS = 3e4;
    const WATCH_MAX_MS = 864e5;
    const WATCH_MAX = 64;
    const GC_DEFAULT_MS = 3e5;
    const GC_MAX_MS = 7 * 864e5;
    const FINAL = /* @__PURE__ */ new Set(["not_in_manifest", "bad_request", "server_not_found", "capability_disabled", "capability_removed"]);
    const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
    const err = (code, message, extra = {}) => ({ code, message, ...extra });
    function stable(value) {
      if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
      if (isRecord(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
      return JSON.stringify(value) ?? "null";
    }
    const keyOf = (server, tool, input) => `${server}
${tool}
${stable(input ?? {})}`;
    register((host) => {
      const flights = /* @__PURE__ */ new Map();
      const callers = /* @__PURE__ */ new Map();
      const live = /* @__PURE__ */ new Set();
      const cache = /* @__PURE__ */ new Map();
      const writes = /* @__PURE__ */ new Set();
      const reads = /* @__PURE__ */ new Set();
      const learn = (server, tool, readOnly) => {
        const name = `${server}
${tool}`;
        if (readOnly) {
          reads.add(name);
          writes.delete(name);
        } else {
          writes.add(name);
          reads.delete(name);
        }
      };
      const watches = /* @__PURE__ */ new Map();
      const learnFrom = (server, tools) => {
        if (typeof server !== "string" || !Array.isArray(tools)) return;
        for (const tool of tools) if (isRecord(tool) && typeof tool.name === "string") learn(server, tool.name, isRecord(tool.annotations) && tool.annotations.readOnlyHint === true);
      };
      async function run(server, tool, input, watch2, signal, onWait) {
        let r;
        try {
          r = await fetch(host.api("mcp/call"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ server, tool, input, client: host.client, brokerGen: host.gen(), ...watch2 ? { watch: true } : {} }),
            credentials: "same-origin",
            signal
          });
        } catch (e) {
          if (signal.aborted) throw err("cancelled", "The call was cancelled.", { server, tool });
          throw err("upstream_error", `The connector call could not be sent: ${String(e?.message ?? e)}`, { server, tool, retryable: true });
        }
        if (!r.ok || !r.body) {
          const out = await r.json().catch(() => null);
          throw isRecord(out?.error) ? out.error : err("upstream_error", `HTTP ${r.status}`, { server, tool, retryable: true });
        }
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffered = "";
        const line = (text) => {
          let ev;
          try {
            ev = JSON.parse(text);
          } catch {
            return null;
          }
          if (!isRecord(ev)) return null;
          if (ev.t === "wait") onWait(null);
          else if (ev.t === "ask" && typeof ev.url === "string" && /^https?:\/\//i.test(ev.url)) onWait(ev.url);
          else if (ev.t === "done") return { result: ev.result, payload: ev.payload, readOnly: ev.readOnly === true };
          else if (ev.t === "error") {
            const { t: _t, ...rest } = ev;
            throw { ...rest, code: typeof ev.code === "string" ? ev.code : "upstream_error", message: typeof ev.message === "string" ? ev.message : "The connector call failed." };
          }
          return null;
        };
        try {
          for (; ; ) {
            const { value, done } = await reader.read();
            if (done) break;
            buffered += decoder.decode(value, { stream: true });
            let at;
            while ((at = buffered.indexOf("\n")) >= 0) {
              const text = buffered.slice(0, at).trim();
              buffered = buffered.slice(at + 1);
              const out2 = text ? line(text) : null;
              if (out2) return out2;
            }
          }
          buffered += decoder.decode();
          const out = buffered.trim() ? line(buffered.trim()) : null;
          if (out) return out;
        } catch (e) {
          if (signal.aborted) throw err("cancelled", "The call was cancelled.", { server, tool });
          if (isRecord(e) && typeof e.code === "string") throw e;
          throw err("upstream_error", `The connector call broke: ${String(e?.message ?? e)}`, { server, tool, retryable: true });
        } finally {
          reader.cancel().catch(() => {
          });
        }
        throw err("upstream_error", "The connector call ended without an answer.", { server, tool, retryable: true });
      }
      const gcOf = (opts) => {
        const ms = isRecord(opts) && typeof opts.gcTime === "number" ? opts.gcTime : GC_DEFAULT_MS;
        return Math.max(0, Math.min(ms, GC_MAX_MS));
      };
      function store(key, done, opts) {
        const old = cache.get(key);
        if (old?.gc) clearTimeout(old.gc);
        const entry = { done, storedAt: Date.now(), gc: null };
        cache.set(key, entry);
        touch(key, entry, opts);
      }
      function touch(key, entry, opts) {
        if (entry.gc) clearTimeout(entry.gc);
        entry.gc = setTimeout(() => {
          if (cache.get(key) === entry) cache.delete(key);
        }, gcOf(opts));
      }
      const answerOf = (done, from) => ({ ...done.result, payload: done.payload, ...from ? { cache: from } : {} });
      function flight(key, server, tool, input, watch2, share) {
        const have = share ? flights.get(key) : void 0;
        if (have) return have;
        const controller = new AbortController();
        const f = {
          controller,
          waiters: /* @__PURE__ */ new Set(),
          waiting: false,
          promise: run(server, tool, input, watch2, controller.signal, (url) => {
            f.waiting = true;
            for (const id of f.waiters) {
              host.toPage({ __frame_cap_ack: true, id });
              host.ask(id, url);
            }
          })
        };
        if (share) flights.set(key, f);
        live.add(f);
        const clear = () => {
          live.delete(f);
          if (flights.get(key) === f) flights.delete(key);
          for (const id of f.waiters) host.ask(id, null);
        };
        f.promise.then(clear, clear);
        return f;
      }
      function callTool(id, args, reply) {
        const [server, tool, input, rawCache] = args;
        const opts = rawCache === false ? false : isRecord(rawCache) ? rawCache : void 0;
        const key = keyOf(server, tool, input);
        const write = writes.has(`${server}
${tool}`);
        if (opts !== false && !write) {
          const stored = cache.get(key);
          const stale = isRecord(opts) && typeof opts.staleTime === "number" ? opts.staleTime : 0;
          if (stored && !(isRecord(opts) && opts.refresh) && Date.now() - stored.storedAt < stale) {
            touch(key, stored, opts);
            return reply({ result: answerOf(stored.done, { storedAt: stored.storedAt, revalidating: false }) });
          }
        }
        const f = flight(`call
${key}`, server, tool, input, false, reads.has(`${server}
${tool}`));
        f.waiters.add(id);
        callers.set(id, f);
        if (f.waiting) host.toPage({ __frame_cap_ack: true, id });
        f.promise.then(
          (done) => {
            if (!callers.delete(id)) return;
            learn(server, tool, done.readOnly);
            if (done.readOnly && opts !== false && done.result?.isError !== true) store(key, done, opts);
            reply({ result: answerOf(done) });
          },
          (error) => {
            if (!callers.delete(id)) return;
            reply({ error });
          }
        );
      }
      function cancel(id) {
        const f = callers.get(id);
        if (!f) return;
        callers.delete(id);
        host.ask(id, null);
        f.waiters.delete(id);
        if (!f.waiters.size) f.controller.abort();
      }
      const hidden = () => document.visibilityState === "hidden";
      const tell = (id, ev) => host.toPage({ __frame_mcp_watch: true, watch: id, ev });
      function schedule(id, w, ms) {
        if (w.timer) clearTimeout(w.timer);
        w.timer = setTimeout(() => void poll(id, w), Math.max(0, ms));
      }
      async function poll(id, w, forced = false) {
        if (watches.get(id) !== w) return;
        w.timer = null;
        if (hidden() && !forced) return;
        if (w.busy) return;
        w.busy = true;
        const first = w.last === 0;
        w.last = Date.now();
        const key = keyOf(w.server, w.tool, w.input);
        const stored = w.cache !== false ? cache.get(key) : void 0;
        const stale = isRecord(w.cache) && typeof w.cache.staleTime === "number" ? w.cache.staleTime : 0;
        try {
          if (stored && Date.now() - stored.storedAt < stale && !forced) {
            touch(key, stored, w.cache);
            tell(id, { type: "data", result: answerOf(stored.done, { storedAt: stored.storedAt, revalidating: false }) });
            return;
          }
          if (stored && first) tell(id, { type: "data", result: answerOf(stored.done, { storedAt: stored.storedAt, revalidating: true }) });
          const done = await flight(`watch
${key}`, w.server, w.tool, w.input, true, true).promise;
          if (watches.get(id) !== w) return;
          learn(w.server, w.tool, done.readOnly);
          if (done.readOnly && w.cache !== false && done.result?.isError !== true) store(key, done, w.cache);
          tell(id, { type: "data", result: answerOf(done) });
        } catch (error) {
          if (watches.get(id) !== w) return;
          const code = isRecord(error) ? String(error.code) : "";
          if (code === "cancelled") return;
          const final = FINAL.has(code);
          tell(id, { type: "error", error, ...final ? { final: true } : {} });
          if (final) return void watches.delete(id);
        } finally {
          w.busy = false;
          if (watches.get(id) === w && w.again) {
            w.again = false;
            if (w.timer) clearTimeout(w.timer);
            w.timer = null;
            void poll(id, w, true);
          } else if (watches.get(id) === w && !w.timer) schedule(id, w, w.every);
        }
      }
      function watch(args, reply) {
        const [id, server, tool, input, raw] = args;
        if (typeof id !== "string" || !id) return reply({ error: err("bad_request", "watch: an id.") });
        if (watches.has(id)) return reply({ result: null });
        if (watches.size >= WATCH_MAX) return reply({ error: err("bad_request", `At most ${WATCH_MAX} watches per view: stop one before starting another.`, { server, tool }) });
        const o = isRecord(raw) ? raw : {};
        const every = Math.min(WATCH_MAX_MS, Math.max(WATCH_MIN_MS, typeof o.refetchInterval === "number" ? o.refetchInterval : WATCH_MIN_MS));
        const w = { server, tool, input: isRecord(input) ? input : {}, cache: o.cache === false ? false : isRecord(o.cache) ? o.cache : void 0, every, last: 0, timer: null, busy: false, again: false };
        watches.set(id, w);
        reply({ result: null });
        void poll(id, w);
      }
      function unwatch(id) {
        const w = watches.get(id);
        if (!w) return;
        if (w.timer) clearTimeout(w.timer);
        watches.delete(id);
      }
      document.addEventListener("visibilitychange", () => {
        if (hidden()) return;
        for (const [id, w] of watches) {
          if (w.busy) continue;
          const due = w.last + w.every - Date.now();
          if (due <= 0) void poll(id, w);
          else schedule(id, w, due);
        }
      });
      function invalidate(server, tool, input) {
        const match = (s, t, i) => (typeof server !== "string" || s === server) && (typeof tool !== "string" || t === tool) && (!isRecord(input) || stable(i) === stable(input));
        for (const [key, entry] of [...cache]) {
          const [s, t, i] = key.split("\n");
          if (match(s, t, JSON.parse(i))) {
            if (entry.gc) clearTimeout(entry.gc);
            cache.delete(key);
          }
        }
        for (const [id, w] of watches) {
          if (!match(w.server, w.tool, w.input)) continue;
          if (w.busy) w.again = true;
          else void poll(id, w, true);
        }
      }
      async function read(path, body) {
        try {
          const r = body ? await fetch(host.api(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, client: host.client }), credentials: "same-origin" }) : await fetch(host.api(`${path}?client=${encodeURIComponent(host.client)}`), { credentials: "same-origin" });
          const out = await r.json().catch(() => null);
          if (isRecord(out) && out.error) return { error: out.error };
          if (isRecord(out) && "result" in out) return { result: out.result };
          return { error: err("upstream_error", `HTTP ${r.status}`, { retryable: true }) };
        } catch (e) {
          return { error: err("upstream_error", String(e?.message ?? e), { retryable: true }) };
        }
      }
      return {
        answer: (m, reply) => {
          const args = Array.isArray(m.args) ? m.args : [];
          const id = String(m.id ?? "");
          switch (m.method) {
            case "callTool":
              return callTool(id, args, reply);
            case "cancelCall":
              cancel(String(args[0] ?? ""));
              return reply({ result: null });
            case "listTools":
              return void read("mcp/tools", typeof args[0] === "string" ? { server: args[0] } : {}).then((out) => {
                const servers = isRecord(out.result) && Array.isArray(out.result.servers) ? out.result.servers : [];
                for (const s of servers) if (isRecord(s) && s.authStatus === "connected") learnFrom(s.server, s.tools);
                reply(out);
              });
            case "describeTool":
              return void read("mcp/describe", { server: args[0], tool: args[1] }).then((out) => {
                if (isRecord(out.result)) learnFrom(args[0], [out.result]);
                reply(out);
              });
            case "app":
              return void read("mcp/app", { server: args[0], tool: args[1], ...typeof args[2] === "string" ? { uri: args[2] } : {} }).then(reply);
            case "state":
              return void read("mcp/state", null).then(reply);
            case "watch":
              return watch(args, reply);
            case "unwatch":
              unwatch(String(args[0] ?? ""));
              return reply({ result: null });
            case "invalidate":
              invalidate(args[0], args[1], args[2]);
              return reply({ result: null });
            default:
              return reply({ error: err("capability_removed", `mcp.${String(m.method)} is not served here.`) });
          }
        },
        drop: () => {
          for (const f of live) f.controller.abort();
          live.clear();
          flights.clear();
          for (const id of callers.keys()) host.ask(id, null);
          callers.clear();
          for (const w of watches.values()) if (w.timer) clearTimeout(w.timer);
          watches.clear();
          for (const entry of cache.values()) if (entry.gc) clearTimeout(entry.gc);
          cache.clear();
        }
      };
    });
  })();
})();
