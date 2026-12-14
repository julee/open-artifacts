#!/usr/bin/env node
// Prepares a patched upstream checkout for the fork's build, after `npm ci` and before `npm run build`:
//   node fork-prepare.mjs <upstream dir> <fork version> [npm package name for the DSH plugin]
// - Every workspace package.json, plugin manifest and the DSH plugin whose version is the upstream one gets the fork
//   version (so the daemon, its runtime.json and every plugin report it); @openartifactsai/* dependency pins too.
// - With a package name, the DSH plugin is renamed to it (package.json, cordis.patch.yml, PACKAGE_NAME), so DSH's
//   Plugins page can find its updates on npm.
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dir, version, name] = process.argv.slice(2);
if (!dir || !/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: fork-prepare.mjs <upstream dir> <x.y.z> [package name]');
  process.exit(2);
}
const upstream = JSON.parse(readFileSync(join(dir, 'packages/daemon/package.json'), 'utf8')).version;
let changed = 0;

/** Sets `version` (and @openartifactsai pins) from the upstream version to the fork's in one JSON file. */
function bump(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  let touched = false;
  if (data.version === upstream) {
    data.version = version;
    touched = true;
  }
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const [dep, spec] of Object.entries(data[key] ?? {})) {
      if (dep.startsWith('@openartifactsai/') && spec === upstream) {
        data[key][dep] = version;
        touched = true;
      }
    }
  }
  if (!touched) return;
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  changed++;
}

const isDir = (p) => existsSync(p) && statSync(p).isDirectory();
for (const group of ['packages', 'plugins']) {
  for (const entry of readdirSync(join(dir, group))) {
    const root = join(dir, group, entry);
    if (!isDir(root)) continue;
    bump(join(root, 'package.json'));
    // Agent plugin manifests (.grok-plugin/plugin.json, .claude-plugin/plugin.json, …).
    for (const sub of readdirSync(root)) {
      if (sub.startsWith('.') && isDir(join(root, sub))) bump(join(root, sub, 'plugin.json'));
    }
  }
}
console.log(`version ${upstream} -> ${version} in ${changed} files`);

if (name) {
  const dsh = join(dir, 'plugins/dsh');
  const pkgFile = join(dsh, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
  const from = pkg.name;
  pkg.name = name;
  pkg.publishConfig = { access: 'public' };
  // Upstream keeps the workspace copy private and publishes from a staged copy (scripts/build-npm.mjs).
  delete pkg.private;
  // npm Trusted Publishing (OIDC) and provenance check that the package names the repository that publishes it.
  if (process.env.GITHUB_REPOSITORY) {
    pkg.repository = { type: 'git', url: `git+https://github.com/${process.env.GITHUB_REPOSITORY}.git`, directory: 'plugins/dsh' };
  }
  writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  const replaceIn = (file, before, after) => {
    const text = readFileSync(file, 'utf8');
    if (!text.includes(before)) throw new Error(`${file}: ${before} not found`);
    writeFileSync(file, text.split(before).join(after));
  };
  replaceIn(join(dsh, 'cordis.patch.yml'), `name: ${from}`, `name: '${name}'`);
  replaceIn(join(dsh, 'src/server/vendor.ts'), `PACKAGE_NAME = '${from}'`, `PACKAGE_NAME = '${name}'`);
  console.log(`DSH plugin ${from} -> ${name}`);
}
