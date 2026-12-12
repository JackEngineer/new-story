const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('离线车站可以发车、点亮星图、拨动湖水和暂停', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const scripts = await Promise.all(['motion.js', 'station.js'].map(file => readFile(join(__dirname, file), 'utf8')));
  for (const [width, height, moon, lake, train] of [
    [1280, 800, [970, 290], [750, 535], [850, 610]],
    [390, 844, [280, 490], [152, 644], [160, 680]],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2025-01-01T00:00:01Z'));
    await page.setContent(`
      <style>canvas { position:fixed; inset:0; width:100%; height:100%; pointer-events:none }</style>
      <canvas id="night"></canvas><canvas id="glints"></canvas>
      <button id="motion"><svg><path/></svg></button><button data-scene="moon">星图</button>
      <dialog></dialog><script>${scripts.join('\n')}</script>`);
    const frame = () => page.evaluate(() => Array.from(document.querySelectorAll('canvas'), c => c.toDataURL()));
    const count = color => page.evaluate(rgb => {
      const c = document.querySelector('#glints');
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] === rgb[0] && pixels[i + 1] === rgb[1] && pixels[i + 2] === rgb[2]) count++;
      }
      return count;
    }, color);
    const first = await frame();
    await page.clock.runFor(384);
    assert.ok((await frame())[0] !== first[0]);
    await page.touchscreen.tap(...moon);
    await page.clock.runFor(1376);
    assert.ok(await count([255, 247, 194]) >= 10, '月亮应唤出书形星图');
    await page.touchscreen.tap(...lake);
    await page.clock.runFor(512);
    assert.ok(await page.evaluate(([x, y]) => {
      const c = document.querySelector('#night');
      const data = c.getContext('2d').getImageData(Math.round(x * c.width / innerWidth) - 15,
        Math.round(y * c.height / innerHeight) - 4, 31, 10).data;
      return data.filter((v, i) => i % 4 === 0 && v > 149).length > 16;
    }, lake), '点按的水面应出现亮色波纹');
    await page.touchscreen.tap(...train);
    await page.clock.runFor(256);
    assert.ok(await count([160, 255, 192]) > 0, '发车信号应转绿');
    await page.locator('#motion').evaluate(b => b.click());
    const still = await frame();
    await page.touchscreen.tap(...lake);
    await page.clock.runFor(600);
    assert.ok(JSON.stringify(still) === JSON.stringify(await frame()));
    await page.locator('#motion').evaluate(b => b.click());
    await page.clock.runFor(5800);
    assert.equal(await count([255, 247, 194]), 0);
    await page.locator('[data-scene="moon"]').focus();
    await page.keyboard.press('Enter');
    await page.clock.runFor(1376);
    assert.ok(await count([255, 247, 194]) >= 10);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
