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
  await assert.rejects(loadTechnologyCatalog(directory), { message: /^Cannot read technology profile index: .*[/\\]index\.json$/ });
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
