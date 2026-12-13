// The daemon bundle's name before Open Artifact was renamed Open Artifacts (0.22 and earlier). The 0.22 daemon copies a
// runtime an adapter registered into its shared folder only when this file is there; it runs open-artifacts.mjs beside
// it. Written by scripts/legacy-runtime.mjs; do not edit.
import { fileURLToPath } from 'node:url';

const bundle = new URL('./open-artifacts.mjs', import.meta.url);
process.argv[1] = fileURLToPath(bundle);
await import(bundle.href);
