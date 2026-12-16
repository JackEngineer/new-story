const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require('playwright');

async function openReader(t, reducedMotion = 'no-preference', count = 3) {
  const { buildBook } = await import('./build.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'reader-check-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = [];
  for (let num = 1; num <= count; num++) {
    const file = join(dir, num + '.md');
    const paragraphs = Array.from({ length: 42 }, (_, i) =>
      '第' + (i + 1) + '段。' + '海鸥停在一盏**旧灯**上，等远处的船调头。'.repeat(3));
    const volume = num === 2 ? '# 第二卷：远航\n\n' : '';
    const title = num === 8 ? '船笛' : '灯塔';
    await fs.writeFile(file, volume + ['# 第' + num + '章 ' + title + '（v1）', ...paragraphs].join('\n\n'));
    files.push(file);
  }
  const out = join(dir, 'reader.html');
  await buildBook({ title: '小岛', out, files });

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, reducedMotion, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => {
    if (request.url() !== pathToFileURL(out).href) errors.push('检测到外部请求');
  });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.goto(pathToFileURL(out).href);
  await settle();
  return { page, errors, click, settle };
}

test('离线阅读支持连续滚动、跳章、重排和续读', async t => {
  const { page, errors, click, settle } = await openReader(t);
  assert.equal(await page.getByRole('article').count(), 3);
  assert.equal(await page.locator('strong').count(), 3 * 42 * 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);

  await click('目录');
  assert.equal(await page.locator('#contents button').count(), 3);
  assert.equal(await page.locator('#contents button').nth(1).locator('.volume').innerText(), '第二卷：远航');
  await page.getByRole('button', { name: /第2章/ }).click();
  const second = page.getByRole('article').nth(1);
  assert.equal(await second.locator('.chapter .volume').innerText(), '第二卷：远航');
  assert.equal(await second.getByRole('paragraph').count(), 42);
  assert.ok(Math.abs((await second.boundingBox()).y) < 2);
  const target = second.getByRole('paragraph').nth(20);
  const checkPosition = async () => {
    await settle();
    assert.ok(Math.abs((await target.boundingBox()).y) < 4, '应停在原段落');
  };
  await target.evaluate(node => node.scrollIntoView({ block: 'start' }));
  await checkPosition();
  assert.equal(await page.getByRole('banner').isVisible(), false);
  await page.mouse.click(195, 450);
  await click('排版');
  await click('增大字号');
  await click('宽松');
  await click('暖纸');
  await click('关闭');
  await checkPosition();
  await page.setViewportSize({ width: 844, height: 390 });
  await checkPosition();
  await page.reload();
  await checkPosition();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'paper');
  await page.keyboard.press('ArrowRight');
  await settle();
  assert.ok(Math.abs((await page.getByRole('article').last().boundingBox()).y) < 2);
  assert.deepEqual(errors, []);
});

test('长篇目录按章号或标题定位，跳章后显示进度，收起工具不打断连续阅读', async t => {
  const { page, errors, click, settle } = await openReader(t, 'reduce', 27);
  await page.setViewportSize({ width: 320, height: 568 });
  const query = page.getByRole('searchbox', { name: '搜索章节' });
  const entries = page.locator('#contents button:visible');
  const check = async number => {
    await settle();
    assert.equal(await page.locator('#currentNumber').textContent(), '第 ' + number + ' / 27 章');
    assert.equal(await page.locator('#percent').innerText(), (await page.locator('#track').getAttribute('aria-valuenow')) + '%');
    assert.equal(await page.locator('dialog[open], #previewBar:visible').count(), 0);
    assert.ok(Math.abs((await page.locator('article').nth(number - 1).boundingBox()).y) < 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  };
  await check(1);
  assert.equal(await page.locator('#previousChapter').isDisabled(), true);
  await click('目录');
  await query.fill('船笛');
  assert.equal(await entries.count(), 1);
  await query.press('Enter');
  await check(8);
  await click('下一章');
  await check(9);
  await click('上一章');
  await check(8);
  await page.locator('#chapterIndicator').click();
  await query.fill('28');
  assert.equal(await entries.count(), 0);
  assert.ok(await page.locator('#noChapter').isVisible());
  await click('当前章');
  assert.equal(await entries.count(), 27);
  const active = await page.locator('#contents [aria-current]').boundingBox();
  const header = await page.locator('.panel-top').boundingBox();
  assert.ok(active.y >= header.y + header.height && active.y + active.height <= 568);
  await query.fill('第 19 章');
  await entries.click();
  await check(19);
  await page.reload();
  await check(19);
  await click('目录');
  await click('最新章');
  await check(27);
  assert.equal(await page.locator('#nextChapter').isDisabled(), true);
  await page.mouse.wheel(0, 420);
  await page.locator('#chaptersBar').waitFor({ state:'hidden' });
  await page.mouse.click(150, 300);
  await page.locator('#chaptersBar').waitFor();
  await click('全屏阅读');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.mouse.click(150, 300);
  await click('退出全屏');
  await page.waitForFunction(() => !document.fullscreenElement);
  assert.deepEqual(errors, []);
});

test('章首随时间变化，翻目录与手动暂停时静止，刷新保留选择', async t => {
  const { page, errors, click, settle } = await openReader(t);
  const canvas = page.locator('.chapter canvas').first();
  const buffers = () => page.locator('.chapter canvas').evaluateAll(nodes => nodes.map(node => node.width > 0));
  const frame = () => canvas.evaluate(c => c.toDataURL());
  const waitForColor = rgb => page.waitForFunction(([r, g, b]) => {
    const c = document.querySelector('.chapter canvas');
    const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === r && pixels[i + 1] === g && pixels[i + 2] === b) return true;
    }
    return false;
  }, rgb);
  const moving = async () => {
    const before = await frame();
    await page.waitForTimeout(220);
    return before !== await frame();
  };
  assert.ok(await moving(), '章首应有动效');
  assert.deepEqual(await buffers(), [true, false, false]);
  await page.getByRole('button', { name: '放飞天灯' }).first().click();
  await waitForColor([255, 151, 81]);
  await page.getByRole('button', { name: '惊起飞鸟' }).first().click();
  await waitForColor([255, 227, 172]);
  assert.ok(await page.getByRole('banner').isVisible());
  await click('目录');
  await settle();
  assert.equal(await moving(), false);
  await click('关闭');
  assert.ok(await moving());
  await click('暂停背景');
  assert.equal(await moving(), false);
  await page.reload();
  await settle();
  assert.equal(await moving(), false);
  await click('播放背景');
  assert.ok(await moving());
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelectorAll('.chapter canvas')[1].width > 0);
  assert.deepEqual(await buffers(), [false, true, false]);
  assert.deepEqual(errors, []);
});

test('系统减少动态效果时默认静止，允许本次主动播放', async t => {
  const { page, errors, click } = await openReader(t, 'reduce');
  assert.ok(await page.getByRole('button', { name: '播放背景' }).isVisible());
  await click('播放背景');
  assert.ok(await page.getByRole('button', { name: '暂停背景' }).isVisible());
  await page.reload();
  assert.ok(await page.getByRole('button', { name: '播放背景' }).isVisible());
  assert.deepEqual(errors, []);
});

test('书架里的书直接打开也能回首页，单文件阅读页没有空链接', async t => {
  const { page } = await openReader(t);
  const url = page.url();
  const { fileURLToPath } = require('node:url');
  const index = new URL('./index.html', url);
  const home = page.getByRole('link', { name: '返回首页' });
  assert.equal(await home.count(), 0);
  await fs.writeFile(index, '<title>车站</title>');
  const file = fileURLToPath(url);
  const book = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, book.replace('id="book-data">{', 'id="book-data">{"id":"island",'));
  for (const hash of ['', '#station', '#station-toc']) {
    await page.goto(url + hash);
    if (hash === '#station-toc') await page.keyboard.press('Escape');
    assert.equal(await home.count(), 2);
    assert.match(await home.first().innerText(), /首页/);
    await home.first().click();
    assert.equal(page.url(), index.href);
  }
});

test('书架切换小说和段内场景，更新与回首页都保留续读', async t => {
  const { updateLibrary } = await import('./library.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'shelf-check-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const site = join(dir, 'site');
  await fs.mkdir(site);
  const lines = Array.from({ length: 42 }, (_, i) => '风平了。' + '街灯照着石板路。'.repeat(6) + i);
  lines[17] = '窗外下起了雪。';
  await fs.writeFile(join(dir, 'a.md'), ['# 第一章 归途', ...lines].join('\n\n'));
  await fs.writeFile(join(dir, 'b.md'), '# 第二章 港口\n\n海面上，浓雾渐渐笼罩了小船。');
  const books = [
    { id: 'shore', title: '来信', world: 'harbor', chapters: ['a.md'] },
    { id: 'lights', title: '来信', world: 'city', chapters: [{ file: 'a.md', scene: 'storm', cues: [] }] },
  ];
  const config = join(dir, 'shelf.json');
  const update = async () => {
    await fs.writeFile(config, JSON.stringify({ output: 'site', books }));
    await updateLibrary(config);
  };
  await update();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const first = page.locator('article').first();
  const weather = scene => page.waitForFunction(s => document.documentElement.dataset.scene === s, scene);
  const home = page.getByRole('link', { name: '返回首页' }).first();
  const open = () => page.locator('#start').click();
  const goto = n => first.locator('p').nth(n).evaluate(p => p.scrollIntoView({ block: 'center' }));
  await page.goto(pathToFileURL(join(site, 'index.html')).href);
  await open();
  await weather('night');
  await page.getByRole('button', { name: '点亮灯塔' }).click();
  await goto(19);
  await weather('snow');
  await goto(10);
  await weather('night');
  await goto(21);
  await weather('snow');
  await page.keyboard.press('Escape');
  await home.click();
  await page.locator('.books').click();
  await page.locator('.entry').nth(1).click();
  await weather('storm');
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.getByRole('button', { name: '绽放烟花' }).click();
  await home.click();
  books[0].chapters.push('b.md');
  await update();
  await page.reload();
  assert.match(await page.locator('.kicker').innerText(), /已更新 1 章/);
  await page.locator('#myShelf').click();
  const firstBook = page.locator('.shelf .entry').filter({ hasText:'已更新 2 章' });
  assert.match(await firstBook.innerText(), /上次读到第 1 章/);
  await firstBook.click();
  await weather('snow');
  await page.keyboard.press('Escape');
  await home.click();
  assert.match(await page.locator('.kicker').innerText(), /2 章/);
  await open();
  await weather('snow');
  assert.ok(Math.abs((await first.locator('p').nth(21).boundingBox()).y - 350) < 100);
  await page.keyboard.press('ArrowRight');
  await weather('mist');
  assert.deepEqual(errors, []);
});
