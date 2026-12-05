import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
export const dataDir = root => path.join(root, '.flow-story');
export async function save(file, data) {
  await mkdir(path.dirname(file), {recursive:true});
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2));
  await rename(temp, file);
}
export async function load(file) { try { return JSON.parse(await readFile(file,'utf8')); } catch { return null; } }
const excluded = new Set(['.git','.agents','.codex','.flow-story','node_modules','work','public-site','plugins','plugin','test','dist','build','target']);
export async function snapshot(root) {
  const files = {};
  async function visit(dir) {
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
      const full = path.join(dir,entry.name);
      if (entry.isDirectory()) { await visit(full); continue; }
      if (!entry.isFile() || !/\.(html|css|js|mjs|ts|tsx|jsx|vue|java|json|py|yaml|yml|properties)$/.test(entry.name) || /secret|credential|token|lock/i.test(entry.name)) continue;
      const content = await readFile(full,'utf8');
      if (content.length > 60000) continue;
      files[path.relative(root,full)] = createHash('sha256').update(content).digest('hex');
    }
  }
  await visit(root); return files;
}
export function changedFiles(before, after) {
  return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(file=>before[file]!==after[file]);
}
export function redact(text) {
  return text.replace(/(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}/g,'[REDACTED]')
    .replace(/(Bearer\s+)[\w.+\/-]+/gi,'$1[REDACTED]')
    .replace(/((?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|password)\s*[=:]\s*["']?)[^\s,"'&}]+/gi,'$1[REDACTED]');
}
export function validateStory(story) {
  if (!story || typeof story.title !== 'string' || typeof story.summary !== 'string' || !Array.isArray(story.scenes) || story.scenes.length<3 || story.scenes.length>8) throw new Error('설명 형식이 올바르지 않아요.');
  for (const scene of story.scenes) {
    for (const key of ['title','work','experience','from','to','payload','explanation']) if (typeof scene[key] !== 'string') throw new Error(`필수 장면 필드 누락 ${key}`);
    if (!['request','response','result','setup'].includes(scene.kind)) throw new Error('장면 유형 오류');
    if (!Array.isArray(scene.data) || scene.data.length < 1 || scene.data.length > 5 || scene.data.some(field => typeof field.key !== 'string' || typeof field.value !== 'string')) throw new Error('이동 데이터 형식 오류');
  }
  return story;
}
export function run(command,args,options={}) {
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{...options,stdio:['pipe','pipe','pipe']}); let out='',err='';
    child.stdout.on('data',data=>out+=data); child.stderr.on('data',data=>err+=data);
    child.on('error',reject); child.on('close',code=>code===0?resolve(out):reject(new Error(err.slice(-1800)||`exit ${code}`)));
    child.stdin.end(options.input||'');
  });
}
