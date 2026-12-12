const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright');

const sample = {
  title: '雾夜的第十三趟渡轮',
  author: '回声',
  cover: 'train',
  consent: true,
  chapterTitle: '玻璃窗上的航线',
  text: Array.from(
    { length: 38 },
    (_, i) => '远处闪着第' + (i + 1) + '盏灯。列车掠过水面，把河岸折成了两半。',
  ).join('\n\n'),
};

async function visit(t, engine = chromium) {
  const { createStation } = await import('./server.mjs');
  const { openStore } = await import('./store.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'night-ticket-'));
  const db = openStore(dir),
    server = await createStation({ dir });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = 'http://127.0.0.1:' + server.address().port;
  let browser;
  const errors = [];
  t.after(async () => {
    await browser?.close();
    await new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    });
    db.close();
    await rm(dir, { force: true, recursive: true });
    assert.deepEqual(errors, []);
  });
  browser = await engine.launch();
  async function page(width) {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      reducedMotion: 'reduce',
      baseURL: base,
    });
    context.setDefaultTimeout(7000);
    const p = await context.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('request', (req) => {
      if (new URL(req.url()).origin !== base) errors.push('站外请求');
    });
    return p;
  }
  return { db, page };
}
const profile = async (p) => (await p.request.get('/api/ticket')).json();
const visible = async (p) => {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
};
const scrollToLine = (p, n) =>
  p
    .locator('.text p')
    .nth(n - 1)
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
async function marked(p, block, seenCount = 1) {
  const until = Date.now() + 5500;
  let book;
  do {
    book = (await profile(p)).books[0];
    if (book?.block === block && book?.seenCount === seenCount) return;
    await new Promise((done) => setTimeout(done, 90));
  } while (Date.now() < until);
  assert.deepEqual([book?.block, book?.seenCount], [block, seenCount]);
}
for (const engine of [chromium, webkit]) {
  test(engine.name() + ' 首页两种地址进入阅读后都保留选书位置', async t => {
    const { db, page } = await visit(t, engine);
    for (const title of ['车窗里的海', '等雨停的站台']) {
      const { id } = db.submit('samples', { ...sample, title });
      db.review('submissions', id, { action: 'approve' });
    }
    for (const entry of ['/index.html', '/']) {
      const p = await page(1000);
      await p.goto(entry);
      const second = p.locator('.stop').nth(1);
      const title = (await second.innerText()).trim();
      await second.click();
      assert.equal(await p.locator('#stage h1').innerText(), title);
      await p.locator('#start').click();
      await p.locator('#novel article').waitFor();
      await p.getByRole('link', { name: '返回首页' }).first().click();
      await p.waitForURL('**/index.html');
      assert.equal(await p.locator('#stage h1').innerText(), title, entry + ' 返回后应保留第二本书');
      await p.context().close();
    }
  });
  test(
    engine.name() + ' 换浏览器找回连载，续读到段、追更、重读、退出，草稿独立',
    { timeout: 55000 },
    async (t) => {
      const { page, db } = await visit(t, engine);
      const a = await page(1280),
        b = await page(360);
      await a.goto('/ticket');
      await a.locator('[data-identity="issue"]').click();
      await a.locator('#ready').check();
      await a.locator('#issue-form button[type=submit]').click();
      const code = await a.locator('#issued-code').textContent();
      assert.equal(code.length, 43);
      await a.locator('#code-saved').check();
      await a.locator('#finish-code').click();
      assert.equal(await a.locator('#issued-code').count(), 0);
      const submission = (
        await (
          await a.request.post('/api/submissions', {
            data: sample,
            headers: { origin: new URL(a.url()).origin },
          })
        ).json()
      ).submission;
      const id = submission.id;
      db.review('submissions', id, { action: 'approve' });
      await a.goto('/');
      await a.locator('#start').click();
      await a.locator('#saveBook').click();
      await a.locator('#saveBook[aria-pressed=true]').waitFor();
      await scrollToLine(a, 16);
      await marked(a, 16);
      await b.goto('/');
      await b.getByRole('link', { name: '我的车票' }).click();
      await b.locator('[data-identity="restore"]').click();
      await b.locator('#restore-code').fill(code);
      await b.locator('#restore-form button[type=submit]').click();
      await b.locator('[data-identity="menu"]').waitFor();
      await visible(b);
      assert.equal((await profile(a)).id, (await profile(b)).id);
      assert.equal(await b.locator('[data-remove]').count(), 1);
      await b.locator('.manage').click();
      await b.locator('#mine-list .submission').waitFor();
      assert.equal(await b.locator('.submission h3').innerText(), sample.title);
      await b.locator('#write-nav').click();
      await b.locator('#title').fill('只有这张车票能看到的草稿');
      await b.getByRole('link', { name: '我的车票' }).click();
      await b.locator('.current .primary').click();
      await b.locator('#saveBook[aria-pressed=true]').waitFor({ state: 'attached' });

      assert.ok(
        await b
          .locator('.text p')
          .nth(15)
          .evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 3),
      );
      await b.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await marked(b, 38);
      assert.equal((await profile(b)).books[0].finished, true);
      const next = await a.request.post('/api/submissions', {
        data: { ...sample, bookId: id, chapterTitle: '下个渡口' },
        headers: { origin: new URL(a.url()).origin },
      });
      db.review('submissions', (await next.json()).submission.id, { action: 'approve' });
      await b.goto('/ticket');
      await b.getByRole('link', { name: '读新章节' }).click();
      await b.locator('article').nth(1).waitFor();
      await visible(b);
      assert.ok(
        await b
          .locator('article')
          .nth(1)
          .evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 3),
      );
      await b.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await marked(b, 38, 2);
      await b.goto('/ticket');
      await b.getByRole('link', { name: '再读一遍' }).click();
      await b.waitForFunction(() => scrollY < 4);
      await marked(b, 0, 2);
      assert.equal((await profile(b)).books[0].finished, false);
      await b.goto('/ticket');
      await b.locator('[data-identity="menu"]').click();
      await b.locator('[data-view="logout"]').click();
      await b.locator('#logout-ready').check();
      await b.locator('#logout-form button[type=submit]').click();
      await b.locator('[data-identity="issue"]').waitFor();
      assert.equal((await profile(b)).submissions, 0);
      await b.goto('/submit');
      assert.equal(await b.locator('#title').inputValue(), '');
      assert.equal((await profile(a)).submissions, 2);
    },
  );
}

test('中途断线后保留较新的本地位置，重连时补传，其他窗口的新进度优先', async (t) => {
  const { db, page } = await visit(t);
  const { id } = db.submit('demo', sample);
  db.review('submissions', id, { action: 'approve' });
  const a = await page(1000);
  await a.goto('/' + id + '.html');
  await scrollToLine(a, 8);
  await marked(a, 8);
  await a.route('**/progress', (r) => r.abort());
  const failure = a.waitForEvent('requestfailed', { predicate: (r) => r.url().endsWith('/progress') });
  await scrollToLine(a, 19);
  await failure;
  await a.unroute('**/progress');
  await a.reload();

  assert.ok(
    await a
      .locator('.text p')
      .nth(18)
      .evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 3),
  );
  await marked(a, 19);
  const other = await a.context().newPage();
  await other.goto(a.url());
  await a.route('**/progress', (r) => r.abort());
  const second = a.waitForEvent('requestfailed', { predicate: (r) => r.url().endsWith('/progress') });
  await scrollToLine(a, 20);
  await second;
  await scrollToLine(other, 22);
  await marked(other, 22);
  await a.unroute('**/progress');
  await a.reload();

  assert.ok(
    await a
      .locator('.text p')
      .nth(21)
      .evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 3),
  );
});

test('故事来信只选已上架首章，先读一句再揭晓，窄屏、键盘和单书都可用', async t => {
  const { db, page } = await visit(t);
  const p = await page(320);
  const titles = ['倒走的挂钟', '列车从未出发'];
  const ids = titles.map((title, i) => {
    const { id } = db.submit('samples', {
      ...sample, title, text: '窗外下着第' + (i+1) + '场雪。\n\n下一站，石桥。',
    });
    db.review('submissions', id, {action:'approve'});
    return id;
  });
  const pending = db.submit('samples', {...sample,title:'不能进信箱的书'});
  await p.goto('/');
  await p.locator('#encounter').click();
  const h1 = p.locator('#stage h1');
  const opening = await h1.innerText();
  assert.match(opening,/窗外下着第[12]场雪/);
  assert.doesNotMatch(await p.locator('#stage').innerText(),/倒走的挂钟|列车从未出发/);
  await p.keyboard.press('ArrowRight');
  const other = await h1.innerText();
  assert.notEqual(other,opening);
  await p.locator('#unseal').click();
  const index = other.includes('第1场雪') ? 0 : 1;
  assert.equal(await h1.innerText(),titles[index]);
  assert.equal(await p.locator('.mail').getAttribute('aria-expanded'),'true');
  await visible(p);
  await p.locator('#unseal').click();
  await p.locator('#novel article').waitFor();
  assert.equal(new URL(p.url()).pathname,'/'+ids[index]+'.html');
  db.review('submissions',ids[index],{action:'hide'});
  await p.goto('/');
  await p.locator('#encounter').click();
  await p.locator('.mail').click();
  assert.equal(await h1.innerText(),titles[1-index]);
  assert.equal(await p.locator('#another-letter').count(),0);
  assert.ok(!(await p.content()).includes(pending.title));
  await p.keyboard.press('Escape');
  await p.locator('#deck').waitFor();
  await visible(p);
});
