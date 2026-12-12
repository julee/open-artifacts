import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  artifactHostOf,
  localArtifactOrigin,
  localDaemonOrigin,
  localFrameSource,
  localTypeOrigin,
  loopbackHostPort,
  resetLocalAliases,
  retargetLocalName,
  typeHostOf,
} from '../src/local-names.ts';

const ALIAS = '100-64-0-2.sslip.io';

function withAlias(value: string | undefined): void {
  if (value === undefined) delete process.env.OPEN_ARTIFACTS_LOCAL_ALIASES;
  else process.env.OPEN_ARTIFACTS_LOCAL_ALIASES = value;
  resetLocalAliases();
}

afterEach(() => withAlias(undefined));

test('without an alias, alias names are not this computer', () => {
  withAlias(' ');
  assert.equal(loopbackHostPort(`${ALIAS}:4800`), null);
  assert.equal(typeHostOf(`sheets.type.${ALIAS}:4800`), null);
  assert.equal(artifactHostOf(`art_1.frame.${ALIAS}:4800`), null);
});

test('an alias is taken as localhost, its place carried in the port', () => {
  withAlias(`${ALIAS.toUpperCase()}, bad_name, localhost`);
  assert.equal(loopbackHostPort(`${ALIAS}:4800`), `${ALIAS}:4800`);
  assert.equal(loopbackHostPort(ALIAS), ALIAS);
  assert.equal(loopbackHostPort('127.0.0.1:4800'), '4800');
  assert.equal(loopbackHostPort(`evil.${ALIAS}:4800`), null);
  assert.deepEqual(typeHostOf(`sheets.type.${ALIAS}:4800`), { label: 'sheets', port: `${ALIAS}:4800` });
  assert.deepEqual(artifactHostOf(`art_1.frame.${ALIAS}:4800`), { id: 'art_1', port: `${ALIAS}:4800` });
  assert.deepEqual(typeHostOf('sheets.type.localhost:4800'), { label: 'sheets', port: '4800' });
});

test('origins and addresses follow the place', () => {
  withAlias(ALIAS);
  const at = `${ALIAS}:4800`;
  assert.equal(localTypeOrigin('sheets', at), `http://sheets.type.${ALIAS}:4800`);
  assert.equal(localArtifactOrigin('art_1', at), `http://art_1.frame.${ALIAS}:4800`);
  assert.equal(localFrameSource(at), `http://*.frame.${ALIAS}:4800`);
  assert.equal(localFrameSource('4800'), 'http://*.frame.localhost:4800');
  assert.equal(localDaemonOrigin(at), `http://${ALIAS}:4800`);
  assert.equal(localDaemonOrigin('4801'), 'http://127.0.0.1:4801');
  assert.equal(retargetLocalName('http://sheets.type.localhost:4800/s/x/', at), `http://sheets.type.${ALIAS}:4800/s/x/`);
  assert.equal(retargetLocalName(`http://art_1.frame.${ALIAS}:4800/p`, '4801'), 'http://art_1.frame.localhost:4801/p');
  assert.equal(retargetLocalName('http://sheets.type.localhost:4800/', ALIAS), `http://sheets.type.${ALIAS}/`);
  assert.equal(retargetLocalName('http://127.0.0.1:4800/a/x', at), 'http://127.0.0.1:4800/a/x');
});
