import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { snapshot, changedFiles, save, load, dataDir, redact } from './core.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
try {
  if (!process.env.FLOW_STORY_GENERATING) {
    const input = JSON.parse(raw);
    const root = input.cwd;
    if (!path.isAbsolute(root || '')) throw new Error('작업 폴더가 필요해요.');
    const session = String(input.session_id || 'local').replace(/[^\w-]/g, '_');
    const stateFile = path.join(dataDir(root), `start-${session}.json`);
    if (process.argv[2] === 'start') {
      await save(stateFile, {
        files: await snapshot(root), prompt: input.prompt || '',
        turnId: input.turn_id, opened: (await load(stateFile))?.opened || false,
      });
    } else {
      const before = await load(stateFile);
      if (before && (!before.turnId || !input.turn_id || before.turnId === input.turn_id)) {
        const after = await snapshot(root);
        const changed = changedFiles(before.files, after);
        if (changed.length) {
          const sourceContents = {};
          for (const file of changed.slice(0, 8)) {
            try { sourceContents[file] = redact((await readFile(path.join(root, file), 'utf8')).slice(0, 12000)); }
            catch { sourceContents[file] = '[deleted]'; }
          }
          const task = {
            requestId: `${session}-${input.turn_id || Date.now()}`,
            root, prompt: redact(before.prompt), changed, sourceContents,
          };
          await save(path.join(dataDir(root), 'last-task.json'), task);
          const response = await fetch(`${process.env.FLOW_STORY_SERVER || 'http://127.0.0.1:8080'}/api/tasks`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(task), signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw new Error(`Spring 요청 오류 (${response.status}). 서버를 확인해 주세요.`);
          const job = await response.json();
          await save(path.join(dataDir(root), 'last-job.json'), job);
          if (!before.opened) {
            const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open',
              [process.env.FLOW_STORY_CLIENT || 'http://127.0.0.1:5173'], { stdio: 'ignore' });
            child.on('error', () => {});
            child.unref();
          }
          await save(stateFile, { ...before, files: after, opened: true });
        }
      }
    }
  }
} catch (error) {
  console.error(`Flow Story: ${error.message}`);
}
process.stdout.write('{}');
