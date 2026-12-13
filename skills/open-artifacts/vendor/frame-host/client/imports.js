// packages/server-sdk/src/frame/client/imports.ts
var references = /* @__PURE__ */ new Map();
var reserved = /* @__PURE__ */ new Set(["then", "toJSON", "constructor", "__proto__", "prototype"]);
var reservedNames = /* @__PURE__ */ new Set(["constructor", "prototype", "use", "contract"]);
var listenerErrorArgument = {
  "room.on": 2,
  "room.onPeers": 1,
  "room.onConnection": 1,
  "room.onFollow": 1,
  "comments.onSendToAgent": 1
};
var namePattern = /^[a-z][a-z0-9]{0,23}$/;
var blocked = (name) => Object.assign(new Error(`This page does not have the ${name} capability.`), { code: "not_granted" });
function reference(name, options) {
  if (typeof name !== "string" || !namePattern.test(name) || reservedNames.has(name)) throw new TypeError("A capability name must be a lowercase identifier.");
  const frame = globalThis.openArtifacts;
  if (options?.contract !== void 0 && options.contract !== frame?.contract) {
    throw new RangeError(`This frame does not serve contract ${options.contract}.`);
  }
  const key = name === "self" ? "artifact" : name;
  const existing = references.get(key);
  if (existing) return existing;
  const initial = frame && Object.hasOwn(frame, key) ? Reflect.get(frame, key) : null;
  let current = typeof initial === "object" && initial !== null ? initial : null;
  const ready = frame ? frame.use(key).then((granted) => {
    current = granted;
  }) : Promise.resolve();
  let pending = 0;
  const invoke = async (member, args, enabled = () => true) => {
    if (pending >= 256) throw Object.assign(new Error("Too many capability calls are waiting for the frame."), { code: "queue_overflow" });
    pending++;
    try {
      const captured = args.map((value) => {
        try {
          return structuredClone(value);
        } catch {
          return value;
        }
      });
      await ready;
      if (!enabled()) return;
      if (!current) throw blocked(key);
      const method = current[member];
      if (typeof method !== "function") throw new TypeError(`${key}.${member} is not a method.`);
      return Reflect.apply(method, current, captured);
    } finally {
      pending--;
    }
  };
  const target = /* @__PURE__ */ Object.create(null);
  const namespace = new Proxy(target, {
    get(_target, member) {
      if (typeof member !== "string" || reserved.has(member)) return void 0;
      if (member === "available") return current !== null;
      if (current) return current[member];
      const listener = `${key}.${member}`;
      if (Object.hasOwn(listenerErrorArgument, listener)) {
        return (...args) => {
          let cancelled = false;
          let stop;
          void invoke(member, args, () => !cancelled).then((result) => {
            if (typeof result !== "function") return;
            if (cancelled) result();
            else stop = () => result();
          }, (error) => {
            if (cancelled) return;
            const handler = args[listenerErrorArgument[listener]];
            if (typeof handler === "function") handler(error);
            else globalThis.reportError(error);
          });
          return () => {
            cancelled = true;
            stop?.();
            stop = void 0;
          };
        };
      }
      return (...args) => invoke(member, args);
    },
    has(_target, member) {
      return member === "available" || typeof member === "string" && !reserved.has(member) && !!current && Object.hasOwn(current, member);
    },
    ownKeys() {
      return ["available", ...Object.keys(current ?? {}).filter((key2) => key2 !== "available" && !reserved.has(key2))];
    },
    getOwnPropertyDescriptor(_target, member) {
      if (member === "available") return { configurable: true, enumerable: false, writable: false, value: current !== null };
      if (!current || typeof member !== "string" || reserved.has(member) || !Object.hasOwn(current, member)) return void 0;
      return { configurable: true, enumerable: true, writable: false, value: current[member] };
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
    setPrototypeOf: () => false,
    preventExtensions: () => false
  });
  const slot = { namespace, ready };
  references.set(key, slot);
  return slot;
}
function at(name, options) {
  return reference(name, options).namespace;
}
async function use(name, options) {
  const slot = reference(name, options);
  await slot.ready;
  return slot.namespace;
}
export {
  at,
  use as default
};
