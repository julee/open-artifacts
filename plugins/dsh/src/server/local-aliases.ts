/**
 * Local aliases for the DSH plugin (fork patch): dsh web reached from another device (over a tailnet) gets the
 * library's addresses on the owner's first local alias instead of this computer's loopback, which is out of reach
 * there. The open route calls {@link forDevice} (wired by the fork's codemod, `scripts/fork-codemod.mjs`).
 */
import { localAliases } from '@openartifactsai/protocol/local-names';

/** A host name (no port) that means the computer DSH runs on to whoever uses it. */
const isLoopbackName = (name: string): boolean => {
  const n = name.toLowerCase().replace(/^\[|\]$/g, '');
  return n === 'localhost' || n.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(n) || n === '::1';
};

/** Whether a request came from a page served at an address other than this computer's loopback. */
export function fromAnotherDevice(request: Request): boolean {
  const names: string[] = [];
  for (const header of ['x-forwarded-host', 'host']) {
    const value = request.headers.get(header);
    if (value) names.push(value.split(',')[0]!.trim());
  }
  try {
    names.push(new URL(request.url).host);
  } catch {
    // No address: the headers decide.
  }
  return names.some((host) => {
    const name = host.startsWith('[') ? host.slice(1, host.indexOf(']')) : host.replace(/:\d+$/, '');
    return !!name && !isLoopbackName(name);
  });
}

/** A daemon address on this computer's loopback (`http://127.0.0.1:4800/a/x`) on the first local alias instead. */
export function onLocalAlias(address: string): string {
  const alias = localAliases()[0];
  if (!alias) return address;
  try {
    const url = new URL(address);
    if (url.protocol !== 'http:' || !isLoopbackName(url.hostname)) return address;
    url.hostname = alias;
    return url.href;
  } catch {
    return address;
  }
}

/** An answer whose `url` is the library's address, as the device that asked can open it. */
export function forDevice<T extends { url: string }>(request: Request, answer: T): T {
  return fromAnotherDevice(request) ? { ...answer, url: onLocalAlias(answer.url) } : answer;
}
