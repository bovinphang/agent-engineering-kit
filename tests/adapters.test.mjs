import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { initProject } from '../dist/packages/core/src/engine.js';
import { installAgent, uninstallAgent, verifyAgentInstallation } from '../dist/packages/adapters/src/install.js';

const bin = resolve(import.meta.dirname, '../bin/ai-engineering.mjs');
async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'aek-adapter-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await initProject(root, {});
  return root;
}

for (const [agent, rule] of [['opencode', 'AGENTS.md'], ['gemini', 'GEMINI.md']]) {
  test(agent + ' installs S1/S2 assets idempotently and protects user edits', async t => {
    const root = await project(t);
    const cli = (...args) => JSON.parse(execFileSync(process.execPath, [bin, ...args, '--project', root], {encoding: 'utf8'}));
    const skill = '.' + agent + '/skills/ai-start/SKILL.md';
    const preview = cli('install', agent, '--dry-run');
    assert.ok(preview.actions.includes(skill));
    assert.ok(preview.actions.includes(rule));
    await assert.rejects(readFile(join(root, rule)), {code: 'ENOENT'});
    assert.deepEqual(cli('install', agent), preview);
    const check = cli('adapter-check', agent);
    assert.equal(check.ok, true);
    assert.equal(check.skillsFound, (await readdir(resolve(import.meta.dirname, '../skills'))).length);
    assert.match(await readFile(join(root, rule), 'utf8'), /ai-start/);
    assert.deepEqual(cli('install', agent).actions, []);
    assert.ok(cli('doctor').skills.includes(agent));
    await writeFile(join(root, rule), 'personal guidance');
    await writeFile(join(root, skill), 'personal skill');
    assert.deepEqual(cli('install', agent).conflicts.sort(), [rule, skill].sort());
    assert.deepEqual(cli('adapter-check', agent).modified.sort(), [rule, skill].sort());
    assert.deepEqual(cli('uninstall', agent).conflicts.sort(), [rule, skill].sort());
    assert.equal(await readFile(join(root, rule), 'utf8'), 'personal guidance');
    assert.equal(await readFile(join(root, skill), 'utf8'), 'personal skill');
  });

  test(agent + ' is not selectable for subprocess execution', () => {
    for (const args of [['agent-check', agent], ['agent-stage', agent], ['agent-review', agent],
      ['drive', '--agent', agent], ['drive', '--reviewer', agent]]) {
      const result = spawnSync(process.execPath, [bin, ...args, '--binary', process.execPath], {encoding:'utf8'});
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Unsupported CLI agent/);
    }
  });
}

for (const [first, second] of [['codex', 'opencode'], ['opencode', 'codex']]) {
  test('uninstalling ' + first + ' preserves the shared AGENTS.md for ' + second, async t => {
    const root = await project(t);
    await installAgent(root, first);
    const shared = await readFile(join(root, 'AGENTS.md'), 'utf8');
    assert.ok((await installAgent(root, second)).skipped.includes('AGENTS.md'));
    assert.ok((await uninstallAgent(root, first, {dryRun:true})).skipped.includes('AGENTS.md'));
    await uninstallAgent(root, first);
    assert.equal((await verifyAgentInstallation(root, second)).ok, true);
    await uninstallAgent(root, second);
    await assert.rejects(readFile(join(root, 'AGENTS.md')), {code:'ENOENT'});

    await writeFile(join(root, 'AGENTS.md'), shared);
    await installAgent(root, first);
    await installAgent(root, second);
    await uninstallAgent(root, first);
    await uninstallAgent(root, second);
    assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), shared);
  });
}
