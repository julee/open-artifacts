# Fork patch: local aliases (tailnet access as the owner)

Branch `tailnet-alias`. Names listed in `OPEN_ARTIFACTS_LOCAL_ALIASES` (comma separated) or in
`~/.agents/open-artifacts/local-aliases` (one per line) are treated like `localhost`: `<alias>:<port>` for the daemon's
pages, `<label>.type.<alias>` and `<id>.frame.<alias>` for editors and artifact pages. Use a wildcard-DNS name for the
computer's Tailscale IP, e.g. `100-64-0-2.sslip.io`. Requests must still arrive from the loopback address
(Tailscale userspace-networking mode delivers tailnet connections to 127.0.0.1). Anyone who can reach that address is
the library's owner.

The change comes in two parts, so that upstream's ongoing rework of the call sites does not conflict with it:

- This commit (the patch): only code upstream leaves alone. Protocol `local-names.ts` (alias parsing and builders),
  its test, a `crypto.randomUUID` polyfill for plain-http pages (`runtime/legacy-storage.ts`), and the DSH plugin's
  `src/server/local-aliases.ts` (the open route answers the alias address to another device).
- `scripts/fork-codemod.mjs` in the patch repository: wires these into upstream's call sites (daemon CSP, frame-host
  `frame-src` and the inner shell's outer-origin check, type-server `isLocalHost`, the DSH plugin's open route) by
  anchored replacements, after the patch is applied and before the build. It is not committed here.

Rebuild and deploy:

    node <patch repo>/scripts/fork-codemod.mjs .
    npm ci && npm run build
    (cd plugins/dsh && npm pack --pack-destination ../../dist)
    # ~/.dsh/profiles/web/package.json: "dsh-open-artifacts": "file:<path to that tgz>", then pnpm install there
    node ~/.dsh/profiles/web/node_modules/dsh-open-artifacts/vendor/open-artifacts.mjs daemon stop   # restarts on next use
