const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('离线阅读支持连续滚动、跳章、重排和续读', async t => {
  const { buildBook } = await import('./build.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'reader-check-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = [];
  for (const num of [1, 2, 3]) {
    const file = join(dir, num + '.md');
    const paragraphs = Array.from({ length: 42 }, (_, i) =>
      '第' + (i + 1) + '段。' + '海鸥停在一盏**旧灯**上，等远处的船调头。'.repeat(3));
    await fs.writeFile(file, ['# 第' + num + '章 灯塔（v1）', ...paragraphs].join('\n\n'));
    files.push(file);
  }
  const out = join(dir, 'reader.html');
  await buildBook({ title: '小岛', out, files });

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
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
  assert.equal(await page.getByRole('article').count(), 3);
  assert.equal(await page.locator('strong').count(), 3 * 42 * 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);

  await click('目录');
  await page.getByRole('button', { name: /第2章/ }).click();
  const second = page.getByRole('article').nth(1);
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
