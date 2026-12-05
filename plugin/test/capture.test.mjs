import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { snapshot, changedFiles } from '../scripts/core.mjs';

test('captures Vue and OpenAPI changes while excluding plugin internals', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'flow-capture-'));
  try {
    await mkdir(path.join(root, 'client'));
    await mkdir(path.join(root, 'plugin'));
    await writeFile(path.join(root, 'client', 'App.vue'), '<template>before</template>');
    await writeFile(path.join(root, 'plugin', 'internal.js'), 'ignored');
    const before = await snapshot(root);
    await writeFile(path.join(root, 'client', 'App.vue'), '<template>after</template>');
    await writeFile(path.join(root, 'openapi.yaml'), 'openapi: 3.0.3');
    assert.deepEqual(changedFiles(before, await snapshot(root)).sort(), ['client/App.vue', 'openapi.yaml']);
  } finally { await rm(root, { recursive: true, force: true }); }
});
