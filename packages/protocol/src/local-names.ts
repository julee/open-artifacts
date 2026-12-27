/**
 * The names a browser reaches a computer's type servers by through the daemon's one port: `<label>.type.localhost` for
 * a type's editor, `<artifact id>.frame.localhost` for an artifact's own page origin. A browser resolves every
 * `*.localhost` name to this computer by itself, so a forwarded daemon port (`ssh -L`) carries them all; the port in
 * the name is the one the browser used, which may differ from the daemon's own when the forward maps it to another.
 *
 * Local aliases (fork patch): names the person declares as meaning this computer too, for their own devices on a
 * private network that delivers connections to the loopback (Tailscale in userspace-networking mode does). A name in
 * `OPEN_ARTIFACTS_LOCAL_ALIASES` (comma separated), or one per line in `<OPEN_ARTIFACTS_HOME>/local-aliases`, is taken
 * as `localhost` is: `<alias>` for the daemon's own pages, `<label>.type.<alias>` and `<id>.frame.<alias>` for the
 * named ones. The alias needs wildcard DNS to this computer (`100-64-0-2.sslip.io` resolves every subdomain to
 * 100.64.0.2). Whoever reaches such an address is the library's owner: declare only a network that is yours.
 *
 * A "port" these functions take and answer is the port the browser used (`4800`, `''` for the default one), or, when
 * the browser came by an alias, `<alias>:<port>` (`<alias>` alone for the default port): the place the browser is at.
 *
 * Node only: the label hashes with `node:crypto`.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** A DNS name of two labels or more, lower case. */
const DNS_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

let aliasCache: { names: string[]; at: number } | null = null;

/** How long the aliases file is trusted before it is read again (ms). */
const ALIAS_TTL = 5000;

/** The local aliases this computer's owner declared (see the file comment); `[]` when none. */
export function localAliases(): string[] {
  const now = Date.now();
  if (aliasCache && now - aliasCache.at < ALIAS_TTL) return aliasCache.names;
  let raw = process.env.OPEN_ARTIFACTS_LOCAL_ALIASES ?? '';
  if (!raw.trim()) {
    const home = process.env.OPEN_ARTIFACTS_HOME || join(homedir(), '.agents', 'open-artifacts');
    try {
      raw = readFileSync(join(home, 'local-aliases'), 'utf8');
    } catch {
      raw = '';
    }
  }
  const names = [
    ...new Set(
      raw
        .split(/[\s,]+/)
        .map((s) => s.replace(/#.*$/, '').trim().toLowerCase().replace(/\.$/, ''))
        .filter((s) => DNS_NAME.test(s) && !s.endsWith('.localhost') && s !== 'localhost'),
    ),
  ];
  aliasCache = { names, at: now };
  return names;
}

/** Forgets the aliases read (tests). */
export function resetLocalAliases(): void {
  aliasCache = null;
}

/** Whether a host name (no port) is one of the local aliases or a name under one. */
export function isLocalAliasName(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, '');
  return localAliases().some((alias) => name === alias || name.endsWith(`.${alias}`));
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `(localhost|alias…)` as a regex group. */
function basesGroup(): string {
  return `(localhost${localAliases().map((a) => `|${escape(a)}`).join('')})`;
}

/** `<label>.type.<base>`, with the port the browser used, if any. */
const typeHost = (): RegExp => new RegExp(`^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\\.type\\.${basesGroup()}(?::(\\d{1,5}))?$`);

/** `<artifact id>.frame.<base>`, with the port the browser used, if any. */
const artifactHost = (): RegExp => new RegExp(`^(art_[0-9a-z]+)\\.frame\\.${basesGroup()}(?::(\\d{1,5}))?$`);

/** This computer's own literal names: `127.0.0.1`, `localhost`, `[::1]`, with any port. */
const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/;

/** A type id used as it is in a host name: lower-case letters, digits and inner hyphens, short enough to read. */
const PLAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** The labels made from a hash: no type id is used as one of these, so a hash never names another type's server. */
const HASHED_LABEL = /^t-[0-9a-f]{16}$/;

/**
 * The host-name label of a type: its id when that is already a fit label (`sheets`, `design-system`), else `t-` and
 * 16 hex digits of the id's SHA-256. A type id may hold dots, underscores and capitals and run to 64 characters; a
 * label may not (a dot adds a level, case is not kept, 63 is the limit, and a browser does not delegate a permission
 * policy to a host with an underscore).
 */
export function typeHostLabel(typeId: string): string {
  if (PLAIN_LABEL.test(typeId) && !HASHED_LABEL.test(typeId)) return typeId;
  return `t-${createHash('sha256').update(typeId, 'utf8').digest('hex').slice(0, 16)}`;
}

/** A place (see the file comment) as its base name and port: `4800` → localhost, 4800; `a.b:4800` → a.b, 4800. */
export function placeOf(port: string): { base: string; port: string } {
  const value = String(port ?? '');
  if (!/[a-z]/i.test(value)) return { base: 'localhost', port: value };
  const m = /^(.*?)(?::(\d{1,5}))?$/.exec(value)!;
  return { base: m[1]!.toLowerCase(), port: m[2] ?? '' };
}

/** The place a parsed host is at: its port, or `<alias>:<port>` when the base is an alias. */
function placeAt(base: string, port: string | undefined): string {
  if (base === 'localhost') return port ?? '';
  return port ? `${base}:${port}` : base;
}

/** `:<port>`, or nothing for the default port (`''`). */
const portSuffix = (port: string): string => (port ? `:${port}` : '');

/** `<base>:<port>` of a place, for the end of a name: `localhost:4800`, `a.b:4800`. */
function tailOf(port: string): string {
  const at = placeOf(port);
  return `${at.base}${portSuffix(at.port)}`;
}

/** The origin of a type's editor through the daemon's port: `http://<label>.type.localhost:<port>`. */
export function localTypeOrigin(typeId: string, port: string): string {
  return `http://${typeHostLabel(typeId)}.type.${tailOf(port)}`;
}

/** An artifact's own page origin through the daemon's port: `http://<id>.frame.localhost:<port>`. */
export function localArtifactOrigin(id: string, port: string): string {
  return `http://${id}.frame.${tailOf(port)}`;
}

/** Every artifact page origin at a place, CSP style: `http://*.frame.localhost:<port>`. */
export function localFrameSource(port: string): string {
  return `http://*.frame.${tailOf(port)}`;
}

/** The daemon's own origin at a place: `http://127.0.0.1:<port>`, or `http://<alias>:<port>`. */
export function localDaemonOrigin(port: string): string {
  const at = placeOf(port);
  return `http://${at.base === 'localhost' ? '127.0.0.1' : at.base}${portSuffix(at.port)}`;
}

/** The label and place of a `<label>.type.localhost[:port]` Host header, or `null`. */
export function typeHostOf(host: string | undefined): { label: string; port: string } | null {
  const match = typeHost().exec(String(host ?? '').toLowerCase());
  return match ? { label: match[1]!, port: placeAt(match[2]!, match[3]) } : null;
}

/** The artifact id and place of an `<id>.frame.localhost[:port]` Host header, or `null`. */
export function artifactHostOf(host: string | undefined): { id: string; port: string } | null {
  const match = artifactHost().exec(String(host ?? '').toLowerCase());
  return match ? { id: match[1]!, port: placeAt(match[2]!, match[3]) } : null;
}

/**
 * The place of a Host header that names this computer literally (`127.0.0.1`, `localhost`, `[::1]`), or a local
 * alias, or `null`.
 */
export function loopbackHostPort(host: string | undefined): string | null {
  const value = String(host ?? '').toLowerCase();
  const match = LOOPBACK_HOST.exec(value);
  if (match) return match[1] ?? '';
  const m = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(value);
  if (m && localAliases().includes(m[1]!)) return placeAt(m[1]!, m[2]);
  return null;
}

/**
 * Moves an address on one of these names to another place: `http://sheets.type.localhost:4800/x` with `4801` is
 * `http://sheets.type.localhost:4801/x`, and with `a.b:4800` it is `http://sheets.type.a.b:4800/x`. Any other address
 * comes back as it is.
 */
export function retargetLocalName(address: string, port: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return address;
  }
  if (url.protocol !== 'http:') return address;
  const type = typeHostOf(url.host);
  const art = type ? null : artifactHostOf(url.host);
  if (!type && !art) return address;
  const name = type ? `${type.label}.type` : `${art!.id}.frame`;
  const at = placeOf(port);
  url.hostname = `${name}.${at.base}`;
  url.port = at.port;
  return url.href;
}
