/**
 * Imported first by an editor's entry, for its side effect: values an editor from before the rename kept in this
 * origin's `localStorage` and `sessionStorage` (`open-artifact…` keys) move to their `open-artifacts…` keys before any
 * module reads them (`adoptLegacyBrowserStorage`).
 */
import { adoptLegacyBrowserStorage } from '@openartifactsai/protocol/legacy-wire';

adoptLegacyBrowserStorage();

// Fork patch: a page opened from another device by a local alias (plain http, not a secure context) has no
// `crypto.randomUUID`; `getRandomValues` is there in every context, and makes the same version-4 UUID.
if (typeof globalThis.crypto === 'object' && typeof globalThis.crypto.randomUUID !== 'function' && typeof globalThis.crypto.getRandomValues === 'function') {
  const randomUUID = (): `${string}-${string}-${string}-${string}-${string}` => {
    const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6]! & 0x0f) | 0x40;
    b[8] = (b[8]! & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  try {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: randomUUID, configurable: true, writable: true });
  } catch {
    // A frozen crypto: the page goes without.
  }
}
