"use strict";
(() => {
  // packages/server-sdk/src/frame/client/mcp-app.ts
  var fieldsOf = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
  var APP_START_MS = 3e4;
  var APP_LINK_MS = 1e4;
  var APP_PROTOCOL = "2026-01-26";
  var SECURE_ORIGIN = /^(?:https|wss):\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d{1,5})?$/i;
  function appPolicy(csp) {
    const { connectDomains, resourceDomains } = fieldsOf(csp);
    const origins = (list) => Array.isArray(list) ? list.filter((origin) => typeof origin === "string" && SECURE_ORIGIN.test(origin)) : [];
    const from = origins(resourceDomains);
    const own = { script: ["'unsafe-inline'", "blob:"], style: ["'unsafe-inline'"], img: ["data:", "blob:"], font: ["data:"], media: ["data:", "blob:"], worker: ["blob:"] };
    const connect = origins(connectDomains);
    return [
      "default-src 'none'",
      ...Object.entries(own).map(([kind, sources]) => `${kind}-src ${[...sources, ...from].join(" ")}`),
      `connect-src ${connect.length ? connect.join(" ") : "'none'"}`,
      "base-uri 'none'",
      "form-action 'none'"
    ].join("; ");
  }
  var APP_TYPES = ["text/html;profile=mcp-app", "text/html+mcp"];
  function appDocument(contents) {
    const [page] = contents;
    if (!page || contents.length !== 1 || !APP_TYPES.includes(String(page.mimeType).replaceAll(" ", ""))) return null;
    let html = page.text;
    if (typeof html !== "string") {
      try {
        html = new TextDecoder().decode(Uint8Array.from(atob(String(page.blob)), (char) => char.charCodeAt(0)));
      } catch {
        return null;
      }
    }
    const policy = appPolicy(fieldsOf(fieldsOf(page._meta).ui).csp);
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><base target="_blank">${String(html)}`;
  }
  var Refused = class extends Error {
    code;
    constructor(message, code = -32e3) {
      super(message);
      this.code = code;
    }
  };
  var codeOf = (error) => typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
  function runApp(tool, input, connector, view) {
    let frame = null;
    let timer;
    let closed = false;
    let greeted = false;
    let started = false;
    let notForApps = [];
    let linkAt = -Infinity;
    const close = () => {
      closed = true;
      clearTimeout(timer);
      window.removeEventListener("message", hear);
    };
    const fail = (error) => {
      if (closed) return;
      close();
      view.failed(error);
    };
    const say = (message) => frame?.contentWindow?.postMessage({ jsonrpc: "2.0", ...message }, "*");
    const answers = /* @__PURE__ */ new Map([
      ["ping", () => ({})],
      [
        "ui/initialize",
        () => {
          greeted = true;
          return {
            protocolVersion: APP_PROTOCOL,
            hostInfo: { name: "Open Artifacts", version: "1.0.0" },
            hostCapabilities: { openLinks: {}, serverTools: {}, serverResources: {} },
            hostContext: {
              theme: view.scheme(),
              displayMode: "inline",
              availableDisplayModes: ["inline"],
              platform: "web",
              locale: navigator.language,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
            }
          };
        }
      ],
      ["ui/request-display-mode", () => ({ mode: "inline" })],
      [
        "ui/open-link",
        ({ url }) => {
          const now = Date.now();
          if (typeof url === "string" && /^https?:\/\//i.test(url) && now - linkAt >= APP_LINK_MS) {
            linkAt = now;
            view.open(url);
          }
          return {};
        }
      ],
      [
        "tools/call",
        ({ name, arguments: input2 }) => {
          if (typeof name !== "string" || notForApps.includes(name)) throw new Refused("apps can't call this tool");
          return connector.call(name, fieldsOf(input2));
        }
      ],
      ["resources/read", ({ uri }) => connector.resource(String(uri)).then(({ contents }) => ({ contents }))]
    ]);
    async function answer(id, method, params) {
      let reply;
      try {
        const make = answers.get(method);
        if (!make) throw new Refused("Method not found", -32601);
        reply = { result: await make(params) };
      } catch (error) {
        reply = { error: { code: error instanceof Refused ? error.code : -32e3, message: error instanceof Error ? error.message : String(error) } };
      }
      if (!closed) say({ id, ...reply });
    }
    const first = connector.call(tool, input);
    first.catch(() => void 0);
    async function start() {
      clearTimeout(timer);
      try {
        const result = await first;
        if (closed) return;
        view.live();
        say({ method: "ui/notifications/tool-input", params: { arguments: input } });
        say({ method: "ui/notifications/tool-result", params: result });
      } catch (error) {
        fail(error);
      }
    }
    function hear(ev) {
      if (!frame || ev.source !== frame.contentWindow) return;
      const { id, method, params } = fieldsOf(ev.data);
      if (typeof method !== "string") return;
      if (id !== void 0 && id !== null) return void answer(id, method, fieldsOf(params));
      if (method === "ui/notifications/size-changed") {
        const { height } = fieldsOf(params);
        if (typeof height === "number" && Number.isFinite(height)) view.height(height);
      } else if (method === "ui/notifications/initialized" && !started) {
        started = true;
        void start();
      }
    }
    async function open() {
      const page = await connector.resource().catch(async (error) => {
        if (codeOf(error) !== "consent_required") throw error;
        await first;
        return connector.resource();
      });
      if (closed) return;
      const html = appDocument(page.contents);
      if (html === null) throw new Error(`${tool} has no app that a page can show.`);
      notForApps = page.notForApps;
      window.addEventListener("message", hear);
      frame = view.draw(html);
      let loads = 0;
      frame.addEventListener("load", () => void (loads++ && fail(new Error(`The app of ${tool} went to another page.`))));
      timer = setTimeout(() => fail(new Error(`The app of ${tool} did not start in ${APP_START_MS / 1e3} seconds.`)), APP_START_MS);
    }
    void open().catch(fail);
    return {
      schemeChanged: () => {
        if (greeted && !closed) say({ method: "ui/notifications/host-context-changed", params: { theme: view.scheme() } });
      },
      close
    };
  }

  // packages/server-sdk/src/frame/client/mcp.ts
  (() => {
    "use strict";
    const register = window.__openArtifactsMcp;
    if (typeof register !== "function") return;
    const ANSWER_MS = 13e4;
    const ACKED_MS = 9e5;
    const SHORT_MS = 7e4;
    const NAME = /^[A-Za-z0-9_.:@/-]{1,128}$/;
    const isRecord = (v) => typeof v === "object" && v !== null;
    const isPlain = (v) => {
      if (!isRecord(v) || Array.isArray(v)) return false;
      const proto = Object.getPrototypeOf(v);
      return proto === null || proto === Object.prototype;
    };
    function failure(code, message, extra = {}) {
      return Object.assign(new Error(message), { name: "McpError", ...extra, code, message });
    }
    function failureOf(value, server, tool) {
      const e = isRecord(value) ? value : {};
      const code = typeof e.code === "string" ? e.code : "upstream_error";
      const { code: _c, message: _m, ...rest } = e;
      return failure(code, typeof e.message === "string" ? e.message : "The connector call failed.", { ...server ? { server } : {}, ...tool ? { tool } : {}, ...rest });
    }
    register((host) => {
      const declared = () => {
        const list = host.config().servers;
        return Array.isArray(list) ? list.filter((s) => isRecord(s) && typeof s.server === "string" && Array.isArray(s.tools)) : [];
      };
      const isDeclared = (server, tool) => declared().some((s) => s.server === server && (tool === void 0 || s.tools.includes(tool)));
      function parts(server, tool, input) {
        if (typeof server !== "string" || !NAME.test(server)) return failure("bad_request", "mcp: server is the connector's name, as declared.");
        if (typeof tool !== "string" || !NAME.test(tool)) return failure("bad_request", "mcp: tool is the tool's name, as declared.", { server });
        if (input !== void 0 && input !== null && !isPlain(input)) return failure("bad_request", "mcp: input is a plain object of the tool's arguments.", { server, tool });
        if (!isDeclared(server, tool)) return failure("not_in_manifest", `The page does not declare ${tool} of ${server}: add it to capabilities.mcp.servers.`, { server, tool });
        let copy;
        try {
          copy = input ?? {};
          JSON.stringify(copy);
        } catch {
          return failure("bad_request", "mcp: input must be JSON (no cycles, no functions).", { server, tool });
        }
        return { server, tool, input: copy };
      }
      function cacheOf(value) {
        if (value === void 0 || value === false) return value;
        if (!isPlain(value)) return failure("bad_request", "cache: false, or {staleTime, gcTime, refresh}.");
        for (const key of ["staleTime", "gcTime"]) {
          const n = value[key];
          if (n !== void 0 && (typeof n !== "number" || !Number.isFinite(n) || n < 0)) return failure("bad_request", `cache.${key}: ms, 0 or more.`);
        }
        if (value.refresh !== void 0 && typeof value.refresh !== "boolean") return failure("bad_request", "cache.refresh: true or false.");
        return { ...value.staleTime !== void 0 ? { staleTime: value.staleTime } : {}, ...value.gcTime !== void 0 ? { gcTime: value.gcTime } : {}, ...value.refresh ? { refresh: true } : {} };
      }
      function settle(answer, server, tool) {
        if (!isRecord(answer) || !Array.isArray(answer.content)) throw failure("upstream_error", "The connector call answered nothing usable.", { server, tool, retryable: true });
        const result = answer;
        if (result.isError === true) {
          const text = result.content.find((c) => isRecord(c) && c.type === "text" && typeof c.text === "string");
          const { payload: _p, cache: _c, ...envelope } = result;
          throw failure("tool_error", `${tool} of ${server} failed${text ? `: ${String(text.text).slice(0, 500)}` : "."}`, { server, tool, result: envelope });
        }
        return result;
      }
      const running = /* @__PURE__ */ new Map();
      function callTool(server, tool, input, options) {
        const p = parts(server, tool, input);
        if ("code" in p) return Promise.reject(p);
        if (options !== void 0 && !isPlain(options)) return Promise.reject(failure("bad_request", "callTool options: {cache, signal}.", { server: p.server, tool: p.tool }));
        const o = options ?? {};
        const cache = cacheOf(o.cache);
        if (isRecord(cache) && "code" in cache) return Promise.reject(Object.assign(cache, { server: p.server, tool: p.tool }));
        const signal = o.signal;
        if (signal !== void 0 && !(typeof AbortSignal !== "undefined" && signal instanceof AbortSignal)) return Promise.reject(failure("bad_request", "callTool options.signal: an AbortSignal.", { server: p.server, tool: p.tool }));
        if (signal?.aborted) return Promise.reject(failure("cancelled", "The call was cancelled.", { server: p.server, tool: p.tool }));
        if (!host.framed) return Promise.reject(failure("capability_disabled", "This page is not inside its frame shell.", { server: p.server, tool: p.tool }));
        const id = host.id();
        return new Promise((resolve, reject) => {
          let timer = null;
          let over = false;
          const arm = (ms) => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              host.send(host.id(), "cancelCall", [id]);
              call.end(failure("upstream_error", `${p.tool} of ${p.server} did not answer in time.`, { server: p.server, tool: p.tool, retryable: true }));
            }, ms);
          };
          const onAbort = () => {
            host.send(host.id(), "cancelCall", [id]);
            call.end(failure("cancelled", "The call was cancelled.", { server: p.server, tool: p.tool }));
          };
          const call = {
            end: (error, answer) => {
              if (over) return;
              over = true;
              if (timer) clearTimeout(timer);
              running.delete(id);
              host.route(id, null);
              signal?.removeEventListener("abort", onAbort);
              if (error) return reject(error);
              try {
                resolve(settle(answer, p.server, p.tool));
              } catch (e) {
                reject(e);
              }
            }
          };
          running.set(id, call);
          host.route(id, (m) => {
            if (m.__frame_cap_ack === true) return arm(ACKED_MS);
            if (m.__frame_cap_p === true) return arm(ACKED_MS);
            if (m.__frame_cap_r !== true) return;
            if (m.error != null) call.end(failureOf(m.error, p.server, p.tool));
            else call.end(null, m.result);
          });
          signal?.addEventListener("abort", onAbort, { once: true });
          arm(ANSWER_MS);
          if (!host.send(id, "callTool", [p.server, p.tool, p.input, cache === void 0 ? null : cache])) {
            call.end(failure("upstream_error", "The call could not be sent.", { server: p.server, tool: p.tool, retryable: true }));
          }
        });
      }
      function ask(method, args, server, tool) {
        if (!host.framed) return Promise.reject(failure("capability_disabled", "This page is not inside its frame shell."));
        const id = host.id();
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            host.route(id, null);
            reject(failure("upstream_error", `mcp.${method} did not answer in time.`, { retryable: true }));
          }, SHORT_MS);
          host.route(id, (m) => {
            if (m.__frame_cap_r !== true) return;
            clearTimeout(timer);
            host.route(id, null);
            if (m.error != null) reject(failureOf(m.error, server, tool));
            else resolve(m.result);
          });
          if (!host.send(id, method, args)) {
            clearTimeout(timer);
            host.route(id, null);
            reject(failure("upstream_error", `mcp.${method} could not be sent.`, { retryable: true }));
          }
        });
      }
      function listTools(server) {
        if (server !== void 0 && (typeof server !== "string" || !NAME.test(server))) return Promise.reject(failure("bad_request", "listTools(server?): a connector name."));
        if (typeof server === "string" && !isDeclared(server)) return Promise.reject(failure("not_in_manifest", `The page does not declare the connector ${server}.`, { server }));
        return ask("listTools", [server ?? null], server);
      }
      function describeTool(server, tool) {
        const p = parts(server, tool, void 0);
        if ("code" in p) return Promise.reject(p);
        return ask("describeTool", [p.server, p.tool], p.server, p.tool);
      }
      function app(server, tool, input, view) {
        const p = parts(server, tool, input);
        if ("code" in p) {
          view.failed(p);
          return null;
        }
        const envelope = ({ payload: _p, cache: _c, ...result }) => result;
        return runApp(p.tool, p.input, {
          call: async (name, args) => {
            try {
              return envelope(await callTool(p.server, name, args));
            } catch (error) {
              if (isRecord(error) && error.code === "tool_error" && isRecord(error.result)) return error.result;
              throw error;
            }
          },
          resource: (uri) => ask("app", [p.server, p.tool, uri ?? null], p.server, p.tool)
        }, view);
      }
      const watches = /* @__PURE__ */ new Map();
      const deliver = (w, event) => {
        try {
          w.handler(event);
        } catch (e) {
          console.error("openArtifacts.mcp.watchTool handler threw:", e);
        }
      };
      function startWatch(id, w) {
        host.route(id, (m) => {
          if (m.__frame_cap_r !== true) return;
          host.route(id, null);
          if (m.error != null && watches.delete(id)) deliver(w, { type: "error", error: failureOf(m.error, w.server, w.tool) });
        });
        if (!host.send(id, "watch", [id, w.server, w.tool, w.input, w.options])) {
          host.route(id, null);
          watches.delete(id);
          deliver(w, { type: "error", error: failure("upstream_error", "The watch could not be started.", { server: w.server, tool: w.tool, retryable: true }) });
        }
      }
      function watchTool(server, tool, input, handler, options) {
        if (typeof handler !== "function") throw failure("bad_request", "watchTool(server, tool, input, handler, options?): handler is a function.");
        const report = (error) => {
          queueMicrotask(() => deliver({ handler }, { type: "error", error }));
          return () => void 0;
        };
        const p = parts(server, tool, input);
        if ("code" in p) return report(p);
        if (options !== void 0 && !isPlain(options)) return report(failure("bad_request", "watchTool options: {cache, refetchInterval}.", { server: p.server, tool: p.tool }));
        const o = options ?? {};
        const cache = cacheOf(o.cache);
        if (isRecord(cache) && "code" in cache) return report(Object.assign(cache, { server: p.server, tool: p.tool }));
        const every = o.refetchInterval;
        if (every !== void 0 && (typeof every !== "number" || !Number.isFinite(every) || every <= 0)) return report(failure("bad_request", "refetchInterval: ms between polls.", { server: p.server, tool: p.tool }));
        if (!host.framed) return report(failure("capability_disabled", "This page is not inside its frame shell.", { server: p.server, tool: p.tool }));
        const id = host.id();
        const w = { ...p, handler, options: { ...cache !== void 0 ? { cache } : {}, ...every !== void 0 ? { refetchInterval: every } : {} } };
        watches.set(id, w);
        startWatch(id, w);
        return () => {
          if (!watches.delete(id)) return;
          host.route(id, null);
          host.send(host.id(), "unwatch", [id]);
        };
      }
      function invalidate(server, tool, input) {
        if (server !== void 0 && typeof server !== "string") throw failure("bad_request", "invalidate(server?, tool?, input?): server is a name.");
        if (tool !== void 0 && typeof tool !== "string") throw failure("bad_request", "invalidate(server?, tool?, input?): tool is a name.");
        if (input !== void 0 && !isPlain(input)) throw failure("bad_request", "invalidate(server?, tool?, input?): input is a plain object.");
        if (!host.framed) return;
        host.send(host.id(), "invalidate", [server ?? null, tool ?? null, input ?? null]);
      }
      return {
        callTool,
        listTools,
        describeTool,
        watchTool,
        invalidate,
        app,
        watchEvent: (m) => {
          const id = typeof m.watch === "string" ? m.watch : "";
          const w = watches.get(id);
          const ev = isRecord(m.ev) ? m.ev : null;
          if (!w || !ev) return;
          if (ev.type === "error") {
            if (ev.final === true) watches.delete(id);
            return deliver(w, { type: "error", error: failureOf(ev.error, w.server, w.tool) });
          }
          if (ev.type !== "data") return;
          try {
            deliver(w, { type: "data", result: settle(ev.result, w.server, w.tool) });
          } catch (error) {
            deliver(w, { type: "error", error });
          }
        },
        rewired: (message, gone) => {
          for (const r of [...running.values()]) r.end(gone ? failure("capability_removed", "This version of the artifact no longer declares mcp.") : failure("upstream_error", message, { retryable: true }));
          for (const [id, w] of [...watches]) {
            if (gone) {
              watches.delete(id);
              deliver(w, { type: "error", error: failure("capability_removed", "This version of the artifact no longer declares mcp.", { server: w.server, tool: w.tool }) });
            } else if (!isDeclared(w.server, w.tool)) {
              watches.delete(id);
              deliver(w, { type: "error", error: failure("not_in_manifest", `This version of the artifact no longer declares ${w.tool} of ${w.server}.`, { server: w.server, tool: w.tool }) });
            } else {
              startWatch(id, w);
            }
          }
        },
        pagehide: () => {
          for (const r of [...running.values()]) r.end(failure("cancelled", "The page was closed."));
          for (const id of [...watches.keys()]) host.send(host.id(), "unwatch", [id]);
          watches.clear();
        }
      };
    });
  })();
})();
