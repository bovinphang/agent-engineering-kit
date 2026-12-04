import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as profiles from '../dist/packages/core/src/technology-profiles.js';

const { loadTechnologyCatalog } = profiles;
const cliPath = fileURLToPath(new URL('../bin/ai-engineering.mjs', import.meta.url));
const execFileAsync = promisify(execFile);
const ids = ['typescript', 'c-cpp', 'android', 'ios', 'harmonyos'];

const validEntry = { id: 'sample', name: '示例', summary: '示例技术栈' };

async function withCatalog(t, index, guide) {
  const directory = await mkdtemp(join(tmpdir(), 'aek-technology-profiles-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'index.json'), JSON.stringify(index));
  if (guide !== undefined) {
    await writeFile(join(directory, 'sample.md'), guide);
  }
  return directory;
}

test('内置目录按固定顺序加载五份指南', async () => {
  const catalog = await loadTechnologyCatalog();
  assert.deepEqual(catalog.map(pack => pack.id), ids);

  for (const pack of catalog) {
    assert.ok(pack.name.trim(), pack.id);
    assert.ok(pack.summary.trim(), pack.id);
    const headings = [...pack.guide.matchAll(/^## (.+)$/gm)].map(match => match[1].trim());
    assert.deepEqual(headings, ['环境', '识别线索', '构建与验证', '独立审查', '证据'], pack.id);
    assert.ok(Buffer.byteLength(pack.guide, 'utf8') <= 8192, pack.id);
  }

  const totalGuideBytes = catalog.reduce((total, pack) => {
    return total + Buffer.byteLength(pack.guide, 'utf8');
  }, 0);
  assert.ok(totalGuideBytes <= 40 * 1024);
});

test('自定义目录接受恰好 8192 字节的指南', async t => {
  const guide = '栈'.repeat(2730) + 'ok';
  const directory = await withCatalog(t, [validEntry], guide);
  assert.deepEqual(await loadTechnologyCatalog(directory), [{ ...validEntry, guide }]);
});

test('索引解析失败时报告索引资源', async t => {
  const directory = await withCatalog(t, []);
  await writeFile(join(directory, 'index.json'), '[');
  await assert.rejects(loadTechnologyCatalog(directory), { message: /^Cannot parse technology profile index JSON: .*[/\\]index\.json$/ });
});

const invalidIndexes = [
  ['索引顶层不是数组', validEntry, /^Technology profile index must be an array: .*[/\\]index\.json$/],
  ['索引条目不是对象', [null], /^Invalid technology profile entry: .*[/\\]index\.json entry 1$/],
  ['索引条目缺少 ID', [{ name: '示例', summary: '示例技术栈' }], /^Invalid technology profile ID: .*[/\\]index\.json entry 1$/],
  ['索引条目缺少名称', [{ id: 'sample', summary: '示例技术栈' }], /^Technology profile "sample" needs a nonempty name and summary: .*[/\\]index\.json entry 1$/],
  ['索引条目名称只有空白', [{ ...validEntry, name: ' \t ' }], /^Technology profile "sample" needs a nonempty name and summary: .*[/\\]index\.json entry 1$/],
  ['索引条目摘要不是字符串', [{ ...validEntry, summary: 123 }], /^Technology profile "sample" needs a nonempty name and summary: .*[/\\]index\.json entry 1$/],
  ['索引出现重复 ID', [validEntry, validEntry], /^Duplicate technology profile ID "sample": .*[/\\]index\.json entry 2$/],
  ['索引拒绝正斜杠 ID', [{ ...validEntry, id: 'nested/sample' }], /^Invalid technology profile ID: .*[/\\]index\.json entry 1$/],
  ['索引拒绝反斜杠 ID', [{ ...validEntry, id: 'nested\\sample' }], /^Invalid technology profile ID: .*[/\\]index\.json entry 1$/],
  ['索引拒绝大写 ID', [{ ...validEntry, id: 'Sample' }], /^Invalid technology profile ID: .*[/\\]index\.json entry 1$/],
];

for (const [description, index, message] of invalidIndexes) {
  test(description, async t => {
    const directory = await withCatalog(t, index, '# 有效指南');
    await assert.rejects(loadTechnologyCatalog(directory), { message });
  });
}

for (const [description, guide, error] of [
  ['指南文件缺失', undefined, { code: 'ENOENT', path: /[/\\]sample\.md$/ }],
  ['指南只含空白', ' \n\t', { message: /^Technology profile guide is empty: .*[/\\]sample\.md$/ }],
  ['指南超出 8192 UTF-8 字节', '栈'.repeat(2731), { message: /^Technology profile guide exceeds 8192 UTF-8 bytes: .*[/\\]sample\.md$/ }],
]) {
  test(description, async t => {
    const directory = await withCatalog(t, [validEntry], guide);
    await assert.rejects(loadTechnologyCatalog(directory), error);
  });
}

test('索引拒绝字符串字段中的非法 UTF-8 并报告资源', async t => {
  const directory = await withCatalog(t, [validEntry], '# 有效指南');
  const indexPath = join(directory, 'index.json');
  const index = Buffer.concat([
    Buffer.from('[{"id":"sample","name":"'),
    Buffer.from([0xff]),
    Buffer.from('","summary":"示例技术栈"}]'),
  ]);
  await writeFile(indexPath, index);
  await assert.rejects(loadTechnologyCatalog(directory), error => {
    assert.equal(error.message, 'Invalid UTF-8 technology profile resource: ' + indexPath);
    assert.equal(error.cause.code, 'ERR_ENCODING_INVALID_ENCODED_DATA');
    return true;
  });
});

test('指南拒绝非法 UTF-8 并报告资源', async t => {
  const directory = await withCatalog(t, [validEntry], Buffer.from([0xff]));
  const guidePath = join(directory, 'sample.md');
  await assert.rejects(loadTechnologyCatalog(directory), error => {
    assert.equal(error.message, 'Invalid UTF-8 technology profile resource: ' + guidePath);
    assert.equal(error.cause.code, 'ERR_ENCODING_INVALID_ENCODED_DATA');
    return true;
  });
});

test('指南保留 UTF-8 BOM 并计入字节上限', async t => {
  const guide = '\ufeff' + 'a'.repeat(8189);
  const directory = await withCatalog(t, [validEntry], guide);
  assert.equal((await loadTechnologyCatalog(directory))[0].guide, guide);
  await writeFile(join(directory, 'sample.md'), guide + 'a');
  await assert.rejects(loadTechnologyCatalog(directory), {
    message: /^Technology profile guide exceeds 8192 UTF-8 bytes: .*[/\\]sample\.md$/,
  });
});

test('索引读取失败保留 I/O 诊断并报告资源', async t => {
  const directory = await withCatalog(t, []);
  const indexPath = join(directory, 'index.json');
  await rm(indexPath);
  await assert.rejects(loadTechnologyCatalog(directory), error => {
    assert.equal(error.message, 'Cannot read technology profile index: ' + indexPath);
    assert.equal(error.cause.code, 'ENOENT');
    assert.equal(error.cause.path, indexPath);
    return true;
  });
});

function cli(root, ...args) {
  return JSON.parse(execFileSync(process.execPath, [cliPath, ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

function assertCliError(root, args, message) {
  assert.throws(() => cli(root, ...args), { status: 1, stderr: message });
}

async function withProject(t, initialized = true) {
  const root = await mkdtemp(join(tmpdir(), 'aek profile project '));
  t.after(() => rm(root, { recursive: true, force: true }));
  if (initialized) cli(root, 'init');
  return { root, configPath: join(root, '.ai-engineering', 'config.json') };
}

test('CLI 在未初始化时列出全部包并按精确 ID 展示完整指南', async t => {
  const { root } = await withProject(t, false);
  const catalog = await loadTechnologyCatalog();
  const expectedList = catalog.map(({ id, name, summary }) => ({ id, name, summary, enabled: false }));
  assert.deepEqual(cli(root, 'profile', 'list'), expectedList);
  assert.deepEqual(cli(root, 'profile', 'show', 'android'), catalog.find(pack => pack.id === 'android'));
  assertCliError(root, ['profile', 'show', 'Android'], /unknown technology profile ID.*Android/i);
  assert.deepEqual(await readdir(root), []);
});

test('CLI 的已启用查询和启用命令在未初始化时提示 aek init', async t => {
  const { root } = await withProject(t, false);
  assertCliError(root, ['profile', 'show', '--enabled'], /aek init/);
  assertCliError(root, ['profile', 'enable', 'android'], /aek init/);
  assert.deepEqual(await readdir(root), []);
});

test('CLI 按启用顺序去重并保留旧配置的其他字段', async t => {
  const { root, configPath } = await withProject(t);
  const { technologyProfiles, ...legacyConfig } = JSON.parse(await readFile(configPath, 'utf8'));
  assert.deepEqual(technologyProfiles, []);
  const extendedConfig = { ...legacyConfig, extra: { values: ['保留', 1] } };
  await writeFile(configPath, JSON.stringify(extendedConfig));
  assert.deepEqual(cli(root, 'profile', 'show', '--enabled'), []);

  const otherProject = await withProject(t, false);
  const first = cli(otherProject.root, 'profile', '--project', root, 'enable', 'c-cpp', 'android', 'android');
  assert.deepEqual(first.enabled, ['c-cpp', 'android']);
  assert.equal(first.changed, true);
  assert.match(first.next, /commit.*\.ai-engineering\/config\.json/i);
  const second = cli(otherProject.root, 'profile', 'enable', 'ios', 'android', 'harmonyos', '--project', root);
  const enabled = ['c-cpp', 'android', 'ios', 'harmonyos'];
  assert.deepEqual(second.enabled, enabled);
  assert.equal(second.changed, true);
  assert.deepEqual(JSON.parse(await readFile(configPath, 'utf8')), {
    ...extendedConfig, technologyProfiles: enabled,
  });
  const catalog = await loadTechnologyCatalog();
  assert.deepEqual(cli(root, 'profile', 'show', '--enabled'), enabled.map(id => catalog.find(pack => pack.id === id)));
  assert.deepEqual(cli(root, 'profile', 'list').map(({ id, enabled }) => [id, enabled]), [
    ['typescript', false], ['c-cpp', true], ['android', true], ['ios', true], ['harmonyos', true],
  ]);

  const oldTime = new Date('2020-01-01T00:00:00Z');
  await utimes(configPath, oldTime, oldTime);
  const before = await readFile(configPath);
  const repeated = cli(root, 'profile', 'enable', 'android', 'c-cpp', 'c-cpp');
  assert.deepEqual(repeated.enabled, enabled);
  assert.equal(repeated.changed, false);
  assert.deepEqual(await readFile(configPath), before);
  assert.equal((await stat(configPath)).mtimeMs, oldTime.getTime());
});

test('CLI 拒绝含未知 ID 的整批启用并保持配置字节', async t => {
  const { root, configPath } = await withProject(t);
  const before = await readFile(configPath);
  assertCliError(root, ['profile', 'enable', 'ios', 'nonexistent'], /unknown technology profile ID.*nonexistent/i);
  assert.deepEqual(await readFile(configPath), before);
});

test('CLI 拒绝不支持的 profile 命令、选项和参数组合', async t => {
  const { root, configPath } = await withProject(t);
  const before = await readFile(configPath);
  const cases = [
    [[], /usage.*profile/i],
    [['unknown'], /unknown.*unknown/i],
    [['list', 'android'], /usage.*profile list/i],
    [['show'], /usage.*profile show/i],
    [['show', 'android', 'ios'], /usage.*profile show/i],
    [['show', '--enabled', 'android'], /usage.*profile show/i],
    [['show', 'android', '--enabled'], /usage.*profile show/i],
    [['show', '--enabled', '--enabled'], /usage.*profile show/i],
    [['enable'], /usage.*profile enable/i],
    [['enable', 'android', '--enabled'], /usage.*profile enable/i],
    [['enable', '--bad-option', 'android'], /unknown.*--bad-option/i],
    [['enable', '-x', 'android'], /unknown.*-x/i],
    [['enable', 'android', '--project'], /--project.*path/i],
    [['--project', '--enabled', 'show'], /--project.*path/i],
    [['--project', root, 'enable', 'android', '--project', root], /--project.*once/i],
  ];
  for (const [args, error] of cases) assertCliError(root, ['profile', ...args], error);
  assert.deepEqual(await readFile(configPath), before);
});

test('两个并发 CLI 进程启用不同包时保留两项', async t => {
  const { root, configPath } = await withProject(t);
  await Promise.all(['android', 'ios'].map(id =>
    execFileAsync(process.execPath, [cliPath, 'profile', 'enable', id], { cwd: root }),
  ));
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  assert.deepEqual(config.technologyProfiles.sort(), ['android', 'ios']);
});

test('Core 默认兼容未初始化和旧配置并按配置顺序返回已启用包', async t => {
  const { root, configPath } = await withProject(t, false);
  assert.deepEqual(await profiles.getEnabledTechnologyProfiles(root), []);
  await assert.rejects(profiles.getEnabledTechnologyProfiles(root, { requireProject: true }), /aek init/);
  await mkdir(join(root, '.ai-engineering'));
  assert.deepEqual(await profiles.getEnabledTechnologyProfiles(root), []);
  await writeFile(configPath, '{}');
  assert.deepEqual(await profiles.getEnabledTechnologyProfiles(root), []);
  await writeFile(configPath, JSON.stringify({ technologyProfiles: ['ios', 'android'] }));
  assert.deepEqual((await profiles.getEnabledTechnologyProfiles(root)).map(pack => pack.id), ['ios', 'android']);
});

test('Core 明确报告配置语法、字段类型和未知 ID 错误', async t => {
  const { root, configPath } = await withProject(t);
  for (const [data, message] of [
    ['{', /parse.*config\.json/i],
    ['null', /config.*object/i],
    ['{"technologyProfiles":null}', /technologyProfiles.*array of strings/i],
    ['{"technologyProfiles":"android"}', /technologyProfiles.*array of strings/i],
    ['{"technologyProfiles":[1]}', /technologyProfiles.*array of strings/i],
    ['{"technologyProfiles":["ios","missing-id"]}', /unknown technology profile ID.*missing-id/i],
  ]) {
    await writeFile(configPath, data);
    await assert.rejects(profiles.getEnabledTechnologyProfiles(root), { message });
    await assert.rejects(profiles.enableTechnologyProfiles(root, ['android']), { message });
    assert.equal(await readFile(configPath, 'utf8'), data);
  }
});

test('CLI 拒绝 .ai-engineering 目录链接并保持外部目标完整', async t => {
  const { root } = await withProject(t, false);
  const target = await withProject(t);
  const targetDir = join(target.root, '.ai-engineering');
  const before = await readFile(target.configPath);
  const targetEntries = await readdir(targetDir);
  await symlink(targetDir, join(root, '.ai-engineering'), process.platform === 'win32' ? 'junction' : 'dir');
  const error = /unsafe.*\.ai-engineering/i;
  assertCliError(root, ['profile', 'enable', 'android'], error);
  assertCliError(root, ['profile', 'list'], error);
  assert.deepEqual(await readFile(target.configPath), before);
  assert.deepEqual(await readdir(targetDir), targetEntries);
});

test('CLI 拒绝配置文件符号链接并保持外部内容', { skip: process.platform === 'win32' }, async t => {
  const { root, configPath } = await withProject(t, false);
  const target = await withProject(t);
  const before = await readFile(target.configPath);
  await mkdir(join(root, '.ai-engineering'));
  await symlink(target.configPath, configPath);
  const error = /unsafe.*config\.json/i;
  assertCliError(root, ['profile', 'enable', 'android'], error);
  assertCliError(root, ['profile', 'show', '--enabled'], error);
  assert.deepEqual(await readFile(target.configPath), before);
});

test('CLI 拒绝 .ai-engineering 普通文件和 config.json 目录', async t => {
  const { root, configPath } = await withProject(t, false);
  const projectDir = join(root, '.ai-engineering');
  await writeFile(projectDir, '保留');
  assertCliError(root, ['profile', 'enable', 'android'], /unsafe.*\.ai-engineering/i);
  assert.equal(await readFile(projectDir, 'utf8'), '保留');
  await rm(projectDir);
  await mkdir(configPath, { recursive: true });
  assertCliError(root, ['profile', 'enable', 'android'], /unsafe.*config\.json/i);
  assertCliError(root, ['profile', 'show', '--enabled'], /unsafe.*config\.json/i);
  assert.deepEqual(await readdir(projectDir), ['config.json']);
});
