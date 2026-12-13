#!/usr/bin/env node
// The built-in types share one type server, ../../../type-server/ (its editors, engines and pages), instead of a copy
// each. Written by scripts/vendor-types.mjs; do not edit.
import { main } from '../../../type-server/cli.mjs';

try {
  const code = await main(process.argv.slice(2));
  if (code >= 0) process.exit(code);
} catch (error) {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exit(1);
}
