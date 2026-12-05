import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { save, snapshot, dataDir } from '../scripts/core.mjs';
import { run } from '../scripts/core.mjs';

const hook = fileURLToPath(new URL('../scripts/hook.mjs', import.meta.url));

test('tool completion reports a live change and creates a draft before final analysis', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'flow-hook-'));
  const received = [];
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    received.push({ route: request.url, body: JSON.parse(raw) });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id: 'job', state: 'QUEUED' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await writeFile(path.join(root, 'login.js'), 'export const login = true;');
    const files = await snapshot(root);
    await save(path.join(dataDir(root), 'start-test-session.json'), {
      files, prompt: '로그인 구현', turnId: 'test-turn', opened: true, draftSent: false,
    });
    await writeFile(path.join(root, 'login.js'), 'export const login = false;');
    const input = JSON.stringify({ cwd: root, session_id: 'test-session', turn_id: 'test-turn', tool_name: 'apply_patch' });
    const env = { ...process.env, FLOW_STORY_SERVER: `http://127.0.0.1:${server.address().port}` };
    await run(process.execPath, [hook, 'post'], { cwd: root, env, input });
    await run(process.execPath, [hook, 'stop'], { cwd: root, env, input });
    assert.deepEqual(received.map((item) => item.route), ['/api/activity', '/api/tasks', '/api/activity', '/api/tasks']);
    assert.equal(received[0].body.phase, 'WORKING');
    assert.deepEqual(received[0].body.changed, ['login.js']);
    assert.match(received[1].body.requestId, /-draft$/);
    assert.match(received[3].body.requestId, /-final$/);
    assert.equal(received[3].body.sourceContents['login.js'], 'export const login = false;');
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
