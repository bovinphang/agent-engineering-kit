import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadTechnologyCatalog } from '../dist/packages/core/src/technology-profiles.js';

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
  assert.deepEqual(catalog.map(pack => pack.id), [
    'typescript', 'c-cpp', 'android', 'ios', 'harmonyos',
  ]);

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
