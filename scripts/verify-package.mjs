#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const baseline = '2ac4f95ecbaf3fa4ccd83965c1f67a1f87bb8edf';
const profiles = ['typescript', 'c-cpp', 'android', 'ios', 'harmonyos'];
const windows = process.platform === 'win32';
const npmCli = windows
  ? join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') : undefined;
const run = (cwd, bin, args) => execFileSync(bin, args, { cwd, encoding: 'utf8', timeout: 120000, windowsHide: true });
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const scratch = await mkdtemp(join(tmpdir(), 'aek-package-'));

function npm(cwd, ...args) {
  args.push('--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', join(scratch, 'cache'));
  return npmCli ? run(cwd, process.execPath, [npmCli, ...args]) : run(cwd, 'npm', args);
}

async function pack(cwd) {
  const [archive] = JSON.parse(npm(cwd, 'pack', '--json', '--pack-destination', scratch));
  assert.equal(archive.name, 'agent-engineering-kit');
  assert.equal(archive.version, (await json(join(cwd, 'package.json'))).version);
  for (const {path} of archive.files) {
    assert.doesNotMatch(path, /(^|\/)(\.ai-engineering|\.env(\..*)?|\.npmrc|node_modules)(\/|$)|\.(p12|pem|key|hap|apk)$/i);
  }
  console.log('Packed', archive.filename, archive.integrity);
  return archive;
}

async function install(cwd, archive) {
  if (await mkdir(cwd, { recursive: true })) await writeFile(join(cwd, 'package.json'), '{"private":true}\n');
  npm(cwd, 'install', '--no-save', '--package-lock=false', join(scratch, archive.filename));
  const dir = join(cwd, 'node_modules', archive.name);
  assert.equal((await json(join(dir, 'package.json'))).version, archive.version);
  for (const name of ['aek', 'ai-engineering']) {
    const shim = join('node_modules', '.bin', name);
    // Windows npm shims are batch files. Only the two literal names above enter cmd.
    const help = windows ? run(cwd, 'cmd.exe', ['/d', '/c', shim + '.cmd', 'help']) : run(cwd, shim, ['help']);
    assert.ok(help.includes('v' + archive.version), 'Unexpected CLI banner for ' + name);
  }
  return (...args) => JSON.parse(run(cwd, process.execPath, [join(dir, 'bin/ai-engineering.mjs'), ...args]));
}

try {
  const old = join(scratch, 'baseline');
  const tarball = join(scratch, 'baseline.tar');
  await mkdir(old);
  run(root, 'git', ['archive', '--format=tar', '--output', tarball, baseline]);
  run(old, 'tar', ['-xf', tarball]);
  const previous = await pack(old);
  const candidate = await pack(root);
  assert.equal(previous.version, '0.2.0');
  assert.match(candidate.version, /^0\.3\./);

  const clean = await install(join(scratch, 'clean'), candidate);
  clean('init', '--kind', 'feature');
  for (const agent of ['opencode','gemini']) {
    assert.deepEqual(clean('install', agent).conflicts, []);
    assert.equal(clean('adapter-check', agent).ok, true);
  }
  console.log('PASS clean install, both CLI shims, OpenCode and Gemini assets');

  const project = join(scratch, 'upgrade');
  const legacy = await install(project, previous);
  legacy('init', '--kind', 'feature', '--risk', 'regulated');
  legacy('profile', 'enable', ...profiles);
  legacy('install', 'codex');
  legacy('start', 'Validate package compatibility');
  const initial = legacy('status');
  const custom = ['AGENTS.md', '.agents/skills/ai-start/SKILL.md'];
  for (const path of custom) await writeFile(join(project, path), 'Project-specific ' + path);
  const preserved = ['package.json', ...custom, '.ai-engineering/config.json', '.ai-engineering/state.json'];
  const before = await Promise.all(preserved.map(path => readFile(join(project, path))));

  for (const archive of [candidate, previous]) {
    const cli = await install(project, archive);
    assert.equal(cli('resume').runId, initial.runId);
    const enabled = cli('profile', 'show', '--enabled');
    assert.deepEqual(enabled.map(pack => pack.id), profiles);
    assert.ok(enabled.every(pack => pack.guide.trim().length > 0));
    const {conflicts} = cli('install', 'codex');
    for (const path of custom) assert.ok(conflicts.includes(path), 'Missing conflict ' + path);
    for (const [i,path] of preserved.entries()) assert.deepEqual(await readFile(join(project,path)), before[i], path);
    console.log('PASS', archive === candidate ? 'upgrade' : 'rollback', archive.version, 'run, config, five profiles, custom files');
  }
} finally {
  await rm(scratch, {recursive: true, force: true});
}
