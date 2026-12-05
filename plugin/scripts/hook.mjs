import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { snapshot, changedFiles, save, load, dataDir, redact } from './core.mjs';

const server = process.env.FLOW_STORY_SERVER || 'http://127.0.0.1:8080';
const client = process.env.FLOW_STORY_CLIENT || 'http://127.0.0.1:5173';
const action = process.argv[2];
let raw = '';
for await (const chunk of process.stdin) raw += chunk;

async function post(route, body, timeout = 2500) {
  const response = await fetch(`${server}${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Spring 요청 오류 (${response.status}). 서버를 확인해 주세요.`);
  return response.json();
}

function openClient() {
  const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [client], { stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

async function taskFor(root, before, changed, session, turnId, stage) {
  const sourceContents = {};
  for (const file of changed.slice(0, 8)) {
    try { sourceContents[file] = redact((await readFile(path.join(root, file), 'utf8')).slice(0, 12000)); }
    catch { sourceContents[file] = '[deleted]'; }
  }
  const task = {
    requestId: `${session}-${turnId}-${stage}`,
    root, prompt: redact(before.prompt), changed, sourceContents,
  };
  await save(path.join(dataDir(root), 'last-task.json'), task);
  const job = await post('/api/tasks', task, 5000);
  await save(path.join(dataDir(root), 'last-job.json'), job);
}

try {
  if (!process.env.FLOW_STORY_GENERATING) {
    const input = JSON.parse(raw);
    const root = input.cwd;
    if (!path.isAbsolute(root || '')) throw new Error('작업 폴더가 필요해요.');
    const session = String(input.session_id || 'local').replace(/[^\w-]/g, '_');
    const turnId = String(input.turn_id || 'turn').replace(/[^\w-]/g, '_');
    const stateFile = path.join(dataDir(root), `start-${session}.json`);

    if (action === 'start') {
      const previous = await load(stateFile);
      const before = {
        files: await snapshot(root), prompt: (input.prompt || '').slice(0, 20000), turnId,
        opened: previous?.opened || false, draftSent: false,
      };
      await save(stateFile, before);
      await post('/api/activity', { sessionId: session, turnId, phase: 'WORKING', changed: [] });
    } else if (action === 'post' || action === 'stop') {
      let before = await load(stateFile);
      if (before && before.turnId === turnId) {
        const after = await snapshot(root);
        const changed = changedFiles(before.files, after);
        await post('/api/activity', {
          sessionId: session, turnId, phase: action === 'stop' ? 'FINISHED' : 'WORKING', changed,
        });
        if (changed.length && !before.opened) {
          openClient();
          before = { ...before, opened: true };
          await save(stateFile, before);
        }
        if (changed.length && action === 'post' && !before.draftSent) {
          await taskFor(root, before, changed, session, turnId, 'draft');
          await save(stateFile, { ...before, draftSent: true });
        }
        if (changed.length && action === 'stop') {
          await taskFor(root, before, changed, session, turnId, 'final');
          await save(stateFile, { ...before, files: after, draftSent: false });
        }
      }
    }
  }
} catch (error) {
  console.error(`Flow Story: ${error.message}`);
}
process.stdout.write('{}');
