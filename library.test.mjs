import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, stat, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { updateLibrary } from './library.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'story-library-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const site = join(dir, 'site');
  await mkdir(site);
  const config = join(dir, 'shelf.json');
  const books = [
    { id: 'isle', title: '远岛', world: 'harbor', chapters: ['a.md'] },
    { id: 'sky', title: '长空</script>', world: 'city', chapters: [
      { file: 'b.md', scene: 'night', cues: [{ at: '雾漫过钟楼', scene: 'mist' }] },
    ] },
  ];
  await writeFile(join(dir, 'a.md'), '# 第一章 海上\n\n大雪纷飞。\n\n灯塔下的信。');
  await writeFile(join(dir, 'b.md'), '# 第一章 城里\n\n天色暗了。\n\n雾漫过钟楼。');
  const run = async (output = 'site') => {
    await writeFile(config, JSON.stringify({ output, books }));
    return updateLibrary(config);
  };
  const html = name => readFile(join(site, name + '.html'), 'utf8');
  const data = async name => JSON.parse((await html(name)).match(/id="book-data">([^<]+)</)[1]);
  return { dir, site, run, books, html, data };
}

test('按书架明列的文件生成多书首页，更新只改变对应作品，正文与配置隔离', async t => {
  const { dir, site, run, books, html, data } = await fixture(t);
  await run();
  const sky = await html('sky');
  const index = await html('index');
  assert.equal((await data('isle')).world, 'harbor');
  assert.equal((await data('sky')).title, books[1].title);
  assert.deepEqual((await data('sky')).chapters[0].cues, [{ index: 1, scene: 'mist' }]);
  assert.ok(!index.includes('长空</script>') && !index.includes('雾漫过钟楼') && !sky.includes('灯塔下的信'));
  for (const name of ['isle', 'sky', 'index']) {
    const page = await html(name);
    assert.ok(!page.includes(dir) && !page.includes('b.md'));
    assert.equal((await stat(join(site, name + '.html'))).mode & 0o777, 0o600);
  }
  await writeFile(join(dir, 'c.md'), '# 第二章 桅杆\n\n大雨倾盆。');
  books[0].chapters.push('c.md');
  await run();
  assert.equal((await data('isle')).chapters[1].scene, 'rain');
  assert.equal(await html('sky'), sky);
  assert.ok((await html('index')) !== index);
});

test('离线书架和阅读器直接内嵌同一份站标', async t => {
  const { run, html } = await fixture(t);
  await run();
  const logo = (await readFile(new URL('./logo.svg', import.meta.url), 'utf8')).trim();
  for (const name of ['index', 'isle']) {
    const page = await html(name);
    assert.ok(page.includes(logo), name);
    assert.ok(!page.includes('<!--LOGO-->'), name);
  }
});

test('选书试读只取开启的书的前两段，不改变正文章节', async t => {
  const { run, books, html, dir } = await fixture(t);
  await writeFile(join(dir, 'a.md'), '# 第一章 海上\n\n大雪纷飞。\n\n灯塔下的信。\n\n后面的秘密。');
  await run();
  const reader = await html('isle');
  assert.ok(!(await html('index')).includes('灯塔下的信'));
  books[0].preview = true;
  await run();
  const index = await html('index');
  assert.ok(index.includes('灯塔下的信') && !index.includes('后面的秘密') && !index.includes('雾漫过钟楼'));
  assert.equal(await html('isle'), reader);
});

test('上架时可独立指定封面，换景和原书不变，未知封面不覆盖首页', async t => {
  const { run, books, html } = await fixture(t);
  await run();
  const reader = await html('isle');
  books[0].cover = 'clock';
  await run();
  const page = await html('index');
  const catalog = JSON.parse(page.match(/id="catalog">([^<]+)</)[1]);
  assert.equal(catalog.books[0].cover, 'clock');
  assert.equal(await html('isle'), reader);
  books[0].cover = 'constructor';
  await assert.rejects(run(), /封面/);
  assert.equal(await html('index'), page);
});

test('锚点失效、配置冲突或章节缺失时保留上一版', async t => {
  const { run, books, html } = await fixture(t);
  await run();
  const old = await html('isle');
  books[0].title = '更新后的标题';
  for (const patch of [{ id: 'index' }, { id: 'isle' }, { id: '../here' }, { world: 'unknown' },
    { chapters: [] }, { chapters: ['missing.md'] }, { chapters: ['a.md', 'a.md'] },
    { chapters: [{ file: 'b.md', cues: [{ at: '已经删掉', scene: 'mist' }] }] }]) {
    const book = books[1];
    books[1] = { ...book, ...patch };
    await assert.rejects(run());
    assert.equal(await html('isle'), old);
    books[1] = book;
  }
});

test('不改写无关文件、软链接目标或项目内文件', async t => {
  const { dir, site, run } = await fixture(t);
  const other = join(site, 'sky.html');
  await writeFile(other, '原有内容');
  await assert.rejects(run());
  assert.equal(await readFile(other, 'utf8'), '原有内容');
  await assert.rejects(stat(join(site, 'isle.html')));
  await symlink(process.cwd(), join(dir, 'alias'));
  await assert.rejects(run('alias'));
  const link = join(dir, 'link');
  await mkdir(link);
  await symlink(other, join(link, 'sky.html'));
  await assert.rejects(run('link'));
  assert.equal(await readFile(other, 'utf8'), '原有内容');
});

test('短篇配置不完整时拒绝更新', async t => {
  const { dir, books } = await fixture(t);
  const config = join(dir, 'shelf.json');
  await writeFile(config, JSON.stringify({ output: 'site', books, extras: 'extras.json' }));
  await writeFile(join(dir, 'extras.json'), JSON.stringify({ stories: [{}], openings: [{}] }));
  await assert.rejects(updateLibrary(config), /短篇/);
});

test('替换中途失败会还原已更新页面，并撤回新增页面', async t => {
  const { run, books, html, site } = await fixture(t);
  await run();
  const before = await html('sky');
  const index = await html('index');
  books[1].title = '新书名';
  books.push({ id: 'new', title: '新作品', chapters: ['a.md'] });
  const { default: files } = await import('node:fs/promises');
  const rename = files.rename;
  t.mock.method(files, 'rename', async (from, to) => {
    if (basename(to) === 'index.html') throw new Error('写入失败');
    await rename(from, to);
  });
  await assert.rejects(run());
  assert.equal(await html('sky'), before);
  assert.equal(await html('index'), index);
  await assert.rejects(stat(join(site, 'new.html')));
});

test('限定同一篇章的版本号，换稿后延续场景，多版并存时保留上次成品', async t => {
  const { dir, books, run, data } = await fixture(t);
  const { rename } = await import('node:fs/promises');
  const v1 = join(dir, '港口_v1.md');
  const v2 = join(dir, '港口_v2.md');
  books[0].chapters = [{ file: '港口_v*.md', scene: 'night' }];
  await writeFile(v1, '# 第一章 港口\n\n旧版。');
  await writeFile(join(dir, '港口_v2草稿.md'), '草稿');
  await run();
  await rename(v1, v2);
  await writeFile(v2, '# 第一章 港口\n\n修订版。');
  await run();
  const chapter = (await data('isle')).chapters[0];
  assert.equal(chapter.scene, 'night');
  assert.deepEqual(chapter.paragraphs, ['修订版。']);
  await writeFile(v1, '# 第一章 港口\n\n冲突版本。');
  await assert.rejects(run(), /多个版本/);
  assert.deepEqual((await data('isle')).chapters[0], chapter);
  books[0].chapters = ['*.md'];
  await assert.rejects(run());
});
