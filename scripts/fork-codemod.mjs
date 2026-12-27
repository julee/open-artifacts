#!/usr/bin/env node
// Wires the patch's local aliases into upstream call sites that upstream keeps rewriting:
//   node fork-codemod.mjs <upstream dir>
//
// patches/ holds only code upstream leaves alone (new files, local-names.ts, legacy-storage.ts). The one-line call
// sites live here as replacements anchored on what the code does, not on the lines around it, so upstream can rework
// the surrounding code without a merge conflict. A rule whose anchor is gone fails loudly: that is the moment to look
// at upstream's change, not to guess. A rule already applied is skipped, so the script can run twice.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: fork-codemod.mjs <upstream dir>');
  process.exit(2);
}

const LOCAL_NAMES = '@openartifactsai/protocol/local-names';

/**
 * Each rule: one file, a test that it is already applied (`done`), a replacement (`find` → `replace`, every match;
 * at least one must match), and the imports the replacement needs, each added as its own line before the first import.
 */
const RULES = [
  {
    name: 'daemon: Shell CSP frame-src follows the place the browser is at',
    file: 'packages/daemon/src/daemon.ts',
    done: '`frame-src ${localFrameSource(port)}`',
    find: /`frame-src http:\/\/\*\.frame\.localhost\$\{port \? `:\$\{port\}` : ''\}`/g,
    replace: '`frame-src ${localFrameSource(port)}`',
    imports: [`import { localFrameSource } from '${LOCAL_NAMES}';`],
  },
  {
    name: 'frame-host: the page frame-src by name follows the place of the content origin',
    file: 'packages/server-sdk/src/frame/local.ts',
    done: "frameSrc: named.content.replace(/^http:\\/\\/[^.]+\\./, 'http://*.')",
    find: /^[ \t]*const port = new URL\(named\.shell\)\.port;\n([\s\S]{0,400}?)frameSrc: `http:\/\/\*\.frame\.localhost\$\{port \? `:\$\{port\}` : ''\}`,/gm,
    replace: "$1// The page origins at the same place as this one (`<id>.frame.<localhost or a local alias>:<port>`).\n        frameSrc: named.content.replace(/^http:\\/\\/[^.]+\\./, 'http://*.'),",
    imports: [],
  },
  {
    name: 'inner shell: accept the outer Shell on the local alias this page is served under',
    file: 'packages/server-sdk/src/frame/client/shell.ts',
    done: 'forkOnLocalAlias',
    find: /(let outerOrigin\b[^=\n]*=\s*)LOCAL_ORIGIN\.test\(askedOuter\)/g,
    // The server answers `<label>.type.<alias>` / `<id>.frame.<alias>` only when its owner declared the alias, so an
    // outer `http://<alias>:<port>` on the same port as this page is this computer too.
    replace:
      '$1(LOCAL_ORIGIN.test(askedOuter) || (function forkOnLocalAlias(o: string): boolean { const m = /^http:\\/\\/([a-z0-9.-]+)(:\\d{1,5})?$/.exec(o); return !!m && (location.hostname.endsWith(`.type.${m[1]}`) || location.hostname.endsWith(`.frame.${m[1]}`)) && (m[2] ?? \'\') === (location.port ? `:${location.port}` : \'\'); })(askedOuter))',
    imports: [],
  },
  {
    name: 'type server: isLocalHost takes a local alias as this computer',
    file: 'packages/type-server/src/http.ts',
    done: 'isLocalAliasName(name)',
    find: /(export function isLocalHost\([^)]*\)[^{]*\{[\s\S]*?\n\s*return )([^;\n]+);/g,
    replace: '$1$2 || isLocalAliasName(name);',
    imports: [`import { isLocalAliasName } from '${LOCAL_NAMES}';`],
  },
  {
    name: "DSH plugin: open answers the alias address to another device",
    file: 'plugins/dsh/src/server/routes.ts',
    done: 'forDevice(request, openAnswer(',
    find: /return json\(openAnswer\(opened, view\)\);/g,
    replace: 'return json(forDevice(request, openAnswer(opened, view)));',
    imports: ["import { forDevice } from './local-aliases.ts';"],
  },
];

function addImport(text, line) {
  if (text.includes(line)) return text;
  const at = text.search(/^import /m);
  if (at < 0) throw new Error(`no import statement to add "${line}" before`);
  return `${text.slice(0, at)}${line}\n${text.slice(at)}`;
}

let failed = 0;
for (const rule of RULES) {
  const file = join(dir, rule.file);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.error(`FAIL ${rule.name}: ${rule.file} is gone`);
    failed++;
    continue;
  }
  if (text.includes(rule.done)) {
    console.log(`skip ${rule.name} (already applied)`);
    continue;
  }
  let count = 0;
  let next = text.replace(rule.find, (...args) => {
    count++;
    // Expand $1, $2 … in the replacement from this match's groups.
    return rule.replace.replace(/\$(\d)/g, (_, n) => args[Number(n)] ?? '');
  });
  if (!count) {
    console.error(`FAIL ${rule.name}: anchor not found in ${rule.file} (${rule.find})`);
    failed++;
    continue;
  }
  for (const line of rule.imports) next = addImport(next, line);
  writeFileSync(file, next);
  console.log(`ok   ${rule.name}: ${count} place${count > 1 ? 's' : ''}`);
}
if (failed) {
  console.error(`${failed} codemod rule(s) failed: upstream changed the code they wire into; update scripts/fork-codemod.mjs`);
  process.exit(1);
}
