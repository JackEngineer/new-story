const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function gallery(t, count, options = {}, extras = false) {
  const { updateLibrary } = await import('./library.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'gallery-'));
  const site = join(dir, 'site');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(site);
  const books = Array.from({ length: count }, (_, i) => ({
    id: 'issue-' + i, title: i === 8 ? '深夜很远很远的地方'.repeat(6) : '远行记' + i,
    world: ['harbor', 'city', 'mountain'][i % 3], chapters: ['a.md'], preview: i === 0,
  }));
  await fs.writeFile(join(dir, 'a.md'), '# 第一章 岛\n\n没有船。\n\n一盏灯浮了上来。');
  const add = { stories: [{ title: '节气', hint: '日出', text: ['风停了。'], quote: ['风'], line: 0,
    next: 0, mark: '风', note: '风过', agent: '小星' }],
    openings: [{ place: '岛', time: '晨', title: ['风'], detail: '风起', choices: [['听风', 0]] }] };
  await fs.writeFile(join(dir, 'stories.json'), JSON.stringify(add));
  const config = join(dir, 'shelf.json');
  await fs.writeFile(config, JSON.stringify({ output: 'site', books, extras: extras ? 'stories.json' : undefined }));
  await updateLibrary(config);
  const browser = await chromium.launch();
  const page = await browser.newPage({ offline: true, ...options });
  const errors = [];
  page.setDefaultTimeout(3000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (!r.url().startsWith('file:')) errors.push('非本机请求'); });
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  await page.goto(pathToFileURL(join(site, 'index.html')).href);
  return page;
}

test('封面翻开试读、换书、短篇纸条、目录、键盘和车站往返', async t => {
  const p = await gallery(t, 2, {}, true);
  const current = p.locator('.volume[data-side="0"]');
  const title = () => p.locator('h1').innerText();
  assert.equal(await p.locator('.volume').count(), 3);
  await current.click();
  assert.equal(await current.getAttribute('aria-expanded'), 'true');
  assert.match(await current.locator('.sample').innerText(), /一盏灯/);
  assert.equal(await current.getAttribute('aria-describedby'), 'excerpt-0');
  await p.keyboard.press('Escape');
  assert.equal(await current.getAttribute('aria-expanded'), 'false');
  await p.locator('.volume[data-side="1"]').click();
  assert.equal(await title(), '远行记1');
  assert.doesNotMatch(await current.locator('.sample').textContent(), /一盏灯/);
  await p.keyboard.press('ArrowRight');
  assert.equal(await title(), '节气');
  await p.locator('#start').click();
  assert.equal(await p.locator('article h2').innerText(), '节气');
  assert.equal(await p.locator('article aside').isVisible(), false);
  await p.locator('.short-note summary').click();
  assert.equal(await p.locator('article aside').isVisible(), true);
  await p.keyboard.press('ArrowRight');
  await p.locator('#back').click();
  assert.equal(await title(), '节气');
  await p.locator('#chapters').click();
  assert.equal(await p.locator('article aside').isVisible(), true);
  await p.locator('.close').click();
  await p.locator('.books').click();
  await p.locator('.entry').last().click();
  await p.locator('#back').click();
  assert.equal(await p.locator('#pageTitle').innerText(),'书库');
  await p.locator('.close').click();
  await p.locator('#prev').click();
  await p.locator('#start').click();
  await p.waitForURL('**/issue-1.html#station');
  await p.locator('a.home').first().click();
  assert.equal(await title(), '远行记1');
  await p.locator('.stop').first().click();
  assert.equal(await title(), '远行记0');
  await p.locator('#encounter').click();
  assert.equal(await current.count(), 0);
  await p.locator('#long').click();
  assert.equal(await current.count(), 1);
});

test('拖动换书不误翻，手机与长书名无横向溢出，书多时可以按书名找', async t => {
  const p = await gallery(t, 12, { viewport: { width: 320, height: 568 }, reducedMotion: 'reduce', hasTouch: true });
  const current = p.locator('.volume[data-side="0"]');
  const { x, y, width, height } = await current.boundingBox();
  await p.mouse.move(x + width * .8, y + height / 2);
  await p.mouse.down();
  await p.mouse.move(x + width * .1, y + height / 2, { steps: 6 });
  await p.mouse.up();
  assert.equal(await p.locator('h1').innerText(), '远行记1');
  assert.equal(await current.getAttribute('aria-expanded'), 'false');
  await p.locator('.books').tap();
  await p.locator('#find').fill('远远');
  assert.equal(await p.locator('.entry:visible').count(), 0);
  await p.locator('#find').fill('地方');
  assert.equal(await p.locator('.entry:visible').count(), 1);
  await p.keyboard.press('Escape');
  await p.locator('.close').click();
  for (let i = 0; i < 7; i++) await p.keyboard.press('ArrowRight');
  assert.ok((await p.locator('h1').textContent()).includes('地方'));
  assert.ok(await p.locator('.volume').count() <= 3);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await current.tap();
  assert.equal(await current.getAttribute('aria-expanded'), 'true');
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0);
});

test('仅一本时仍可试读和进入目录，两本时点两边均可切换', async t => {
  const p = await gallery(t, 1);
  assert.equal(await p.locator('#next').isVisible(), false);
  await p.locator('.volume').click();
  await p.locator('#chapters').click();
  await p.locator('#contents button').first().waitFor();
  assert.match(p.url(), /issue-0.html#station$/);
  const two = await gallery(t, 2);
  await two.locator('#prev').click();
  assert.equal(await two.locator('h1').innerText(), '远行记1');
  await two.locator('#next').click();
  assert.equal(await two.locator('h1').innerText(), '远行记0');
});

test('纵向滚轮浏览书库，横向一次切换一本，暂停后仍能翻书', async t => {
  const p = await gallery(t, 3);
  const cover = p.locator('.volume[data-side="0"] .jacket canvas');
  const frame = () => cover.evaluate(c => c.toDataURL());
  await p.locator('.volume[data-side="0"]').hover();
  await p.mouse.wheel(0, 120);
  await p.waitForFunction(() => scrollY > 0);
  assert.equal(await p.locator('h1').innerText(), '远行记0');
  await p.evaluate(() => scrollTo(0,0));
  await p.locator('.volume[data-side="0"]').hover();
  await p.mouse.wheel(120, 0);
  await p.mouse.wheel(42, 0);
  await p.waitForFunction(() => document.querySelector('h1').innerText === '远行记1');
  const first = await frame();
  // 像素动画会连续几帧停在同一格，等实际换帧再暂停。
  await p.waitForFunction(previous => document.querySelector('.volume[data-side="0"] .jacket canvas').toDataURL() !== previous, first);
  await p.locator('#motion').click();
  const paused = await frame();
  await p.waitForTimeout(650);
  assert.equal(await frame(), paused);
  await p.locator('#next').click();
  assert.equal(await p.locator('h1').innerText(), '远行记2');
  await p.locator('.volume[data-side="0"]').click();
  assert.equal(await p.locator('.volume[aria-expanded=true]').count(), 1);
});
