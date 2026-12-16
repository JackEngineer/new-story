import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, stat, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseChapter, renderBook, buildBook, main } from './build.mjs';

const template = '<script type="application/json" id="book"><!--BOOK--></script><style><!--STYLE--></style><script><!--SCENE--></script><script><!--READER--></script>';
const assets = { template, style: 'body { color: red; }', scene: '/* $& <!--READER--> */', reader: '/* reader */' };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'new-story-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, 'project');
  const output = join(root, 'output');
  await mkdir(project);
  await mkdir(output);
  for (const [name, value] of Object.entries({ 'template.html': template, 'reader.css': assets.style, 'motion.js': '/* timeline */', 'worlds.js': '/* worlds */', 'scene.js': assets.scene, 'reader.js': assets.reader })) {
    await writeFile(join(project, name), value);
  }
  return { root, project, output };
}

test('解析中文章序、版本、CRLF 和空行，保留正文标记', () => {
  assert.deepEqual(parseChapter('\ufeff# 第一章：章名（v2）\r\n\r\n第一段 **强调**。\r\n续行。\r\n \r\n第二段。\r\n'), {
    heading: '第一章', title: '章名', paragraphs: ['第一段 **强调**。\n续行。', '第二段。'],
  });
  assert.deepEqual(parseChapter('# 第01章 章名 (v2.1)\n\n正文'), { heading: '第01章', title: '章名', paragraphs: ['正文'] });
});

test('章名前的卷名独立保留，不改变段号或跳过正文', () => {
  assert.deepEqual(parseChapter('\ufeff# 第二卷：远航\r\n \r\n# 第十章：潮声（v2）\r\n\r\n第一段。\r\n\r\n第二段。'), {
    volume: '第二卷：远航', heading: '第十章', title: '潮声', paragraphs: ['第一段。', '第二段。'],
  });
  assert.equal(parseChapter('# 第3卷\n# 第11章 渡口\n风停了。').volume, '第3卷');
  for (const text of ['# 第二卷：远航', '# 第二卷\n\n# 第十章 潮声', '# 第二卷\n不能丢的题记\n# 第十章 潮声\n正文', '# 其他标题\n# 第十章 潮声\n正文']) {
    assert.throws(() => parseChapter(text));
  }
});

test('拒绝无标题和空章', () => {
  for (const text of ['正文', '\n# 第一章 标题\n正文', '# 第一章\n正文', '# 第一章 (v2)\n正文', '# 第一章 标题\n \n']) {
    assert.throws(() => parseChapter(text));
  }
});

test('只替换原模板占位符，JSON 无法结束 script 且能完整还原', () => {
  const content = '</script><img src=x onerror=alert(1)> & $& <!--STYLE--> \u2028\u2029';
  const book = { title: content, chapters: [{ heading: '第一章', title: content, paragraphs: [content] }] };
  const html = renderBook(book, assets);
  const embedded = html.match(/id="book">([\s\S]*?)<\/script>/)[1];
  assert.deepEqual(JSON.parse(embedded), book);
  assert.doesNotMatch(embedded, /[<>&\u2028\u2029]/u);
  assert.ok(html.includes('<style>' + assets.style + '</style>'));
  assert.ok(html.includes('<script>' + assets.scene + '</script>'));
  assert.ok(html.includes('<script>' + assets.reader + '</script>'));
});

test('每个占位符必须恰好存在一次', () => {
  for (const marker of ['BOOK', 'STYLE', 'SCENE', 'READER']) {
    const token = `<!--${marker}-->`;
    assert.throws(() => renderBook({ title: '书', chapters: [] }, { ...assets, template: template.replace(token, '') }));
    assert.throws(() => renderBook({ title: '书', chapters: [] }, { ...assets, template: template + token }));
  }
});

test('只读取指定 Markdown，按参数顺序组装，输出为 0600', async (t) => {
  const { root, project, output } = await fixture(t);
  const first = join(root, 'first.md');
  const second = join(root, 'second.md');
  await writeFile(first, '# 第一章：先\n\n正文一');
  await writeFile(second, '# 第02章 后（v2）\n\n正文二');
  await writeFile(join(root, 'unlisted.md'), '这份文件不能被扫描');
  const out = join(output, 'reader.html');
  await buildBook({ title: '测试书', out, files: [second, first], assetsDir: project });
  const html = await readFile(out, 'utf8');
  const book = JSON.parse(html.match(/id="book">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['后', '先']);
  assert.equal(book.title, '测试书');
  assert.ok(html.includes('/* timeline */\n/* worlds */\n' + assets.scene));
  assert.ok(!html.includes(root));
  assert.equal((await stat(out)).mode & 0o777, 0o600);
});

test('拒绝项目目录、指向项目的软链接和任何已有文件', async (t) => {
  const { root, project, output } = await fixture(t);
  const source = join(root, 'chapter.md');
  await writeFile(source, '# 第一章 标题\n\n正文');
  await symlink(project, join(root, 'alias'));
  const base = { title: '书', files: [source], assetsDir: project };
  await assert.rejects(buildBook({ ...base, out: join(project, 'reader.html') }));
  await assert.rejects(buildBook({ ...base, out: join(root, 'alias', 'reader.html') }));
  await assert.rejects(buildBook({ ...base, out: fileURLToPath(new URL('./forbidden-reader.html', import.meta.url)) }));
  const existing = join(output, 'existing.html');
  await writeFile(existing, '原有文件');
  await assert.rejects(buildBook({ ...base, out: existing }));
  assert.equal(await readFile(existing, 'utf8'), '原有文件');
  await assert.rejects(buildBook({ ...base, out: source }));
  assert.equal(await readFile(source, 'utf8'), '# 第一章 标题\n\n正文');
  await symlink(existing, join(output, 'link.html'));
  await assert.rejects(buildBook({ ...base, out: join(output, 'link.html') }));
});

test('拒绝非 md、目录、无效 UTF-8 和缺少参数，不泄露输入路径', async (t) => {
  const { root, project, output } = await fixture(t);
  const base = { title: '书', out: join(output, 'reader.html'), assetsDir: project };
  const invalid = join(root, 'secret-invalid.md');
  await writeFile(invalid, Buffer.from([0xff]));
  await mkdir(join(root, 'directory.md'));
  for (const files of [[invalid], [join(root, 'missing.md')], [join(root, 'directory.md')], [join(root, 'secret.txt')], []]) {
    await assert.rejects(buildBook({ ...base, files }), error => !error.message.includes(root));
  }
  await assert.rejects(buildBook({ ...base, title: ' ', files: [invalid] }));
  for (const argv of [[], ['--title', '书'], ['--out', '/tmp/x'], ['--unknown'], ['--title', '书', '--title', '另一书', '--out', '/tmp/x', invalid]]) {
    await assert.rejects(main(argv));
  }
});

test('CLI 错误输出不包含原稿路径', () => {
  const secret = join(tmpdir(), 'not-a-real-private-chapter.md');
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./build.mjs', import.meta.url)), '--title', '书', '--out', join(tmpdir(), 'unused-new-story.html'), secret], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.ok(!run.stderr.includes(secret));
  assert.ok(!run.stderr.includes('Error:'));
  assert.equal(run.stdout, '');
});

test('完整 CLI 使用同目录资源生成成品，正文保留给阅读器处理', async (t) => {
  const { root, project, output } = await fixture(t);
  const source = join(root, 'private-source.md');
  await writeFile(source, '# 第01章 标题（v2）\n\n**正文** <script>内容</script>');
  await writeFile(join(project, 'cues.mjs'), await readFile(new URL('./cues.mjs', import.meta.url)));
  await writeFile(join(project, 'build.mjs'), await readFile(new URL('./build.mjs', import.meta.url)));
  const out = join(output, 'offline.html');
  const run = spawnSync(process.execPath, [join(project, 'build.mjs'), '--title', '合成作品', '--out', out, source], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '已生成阅读器，共 1 章。\n');
  assert.equal(run.stderr, '');
  const html = await readFile(out, 'utf8');
  const book = JSON.parse(html.match(/id="book">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(book, { title: '合成作品', chapters: [{ heading: '第01章', title: '标题', paragraphs: ['**正文** <script>内容</script>'], scene: 'night', cues: [] }] });
  assert.ok(!html.includes(source));
});
