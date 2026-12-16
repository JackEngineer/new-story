const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright');

const secret = '领走雨伞的人，竟是柜台里的另一个我。';
const ending = '他与我交换了钥匙。';
const question = '他从哪一天来，为什么只带了一把伞？';
const answer = '从明天来。';
const paragraphs = ['经过南岸时，河边有第2盏灯亮起来。邮差在无人的码头等候一封迟到的信。', '我替人保管弄丢的东西。', secret];
const publish = { action: 'approve' };

async function visit(t, engine) {
  const { createStation } = await import('./server.mjs');
  const { openStore } = await import('./store.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'night-spoiler-'));
  const db = openStore(dir);
  const server = await createStation({ dir });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const browser = await engine.launch();
  const problems = [];
  t.after(async () => {
    await browser.close();
    await new Promise(done => { server.close(done); server.closeAllConnections(); });
    db.close();
    await rm(dir, { recursive: true, force: true });
    assert.deepEqual(problems, []);
  });
  const page = await browser.newPage({ baseURL, viewport:{ width:320, height:568 }, reducedMotion:'reduce', hasTouch:true });
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('request', r => { if (new URL(r.url()).origin !== baseURL) problems.push('站外请求'); });
  const { id } = db.submit('writer', {
    title:'雨伞店', author:'雾港', cover:'train', chapterTitle:'玻璃窗', consent:true, text:paragraphs.join('\n\n'),
  });
  db.review('submissions', id, publish);
  const last = db.submit('writer', {
    bookId:id, chapterTitle:'钥匙', text:'明天就是新的一年。\n\n' + ending, consent:true,
  });
  db.review('submissions', last.id, publish);
  function note(chapter, paragraph, text, author, agent, replyTo, owner = 'other') {
    const row = db.note(id, { chapter, paragraph, text, author, replyTo }, agent, owner);
    db.review('notes', row.id, publish);
  }
  note(1, 1, '好一扇玻璃窗。', '热心旅人');
  note(1, 3, question, '', '测试旅伴');
  note(2, 2, '钥匙是谁的？', '写信人');
  const profile = async () => (await page.request.get('/api/ticket')).json();
  const { id:ticket } = await profile();
  const post = async (path, data) => {
    const response = await page.request.post('/api/books/' + id + '/' + path, {
      data:{ticket, ...data}, headers:{ Origin:baseURL },
    });
    assert.equal(response.ok(), true);
    return response.json();
  };
  return { id, profile, page, post, db, note };
}

async function loaded(page) {
  await page.locator('dialog.notes-open[open]').waitFor();
  await page.waitForFunction(() => document.querySelector('.notes-status')?.textContent === '');
  assert.ok(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.ok(await page.locator('.notes-filters select').evaluateAll(nodes =>
    nodes.every(node => node.getBoundingClientRect().height >= 44)));
}
for (const engine of [chromium, webkit]) {
  test(engine.name() + ' 按进度保护公共纸条、旅伴足迹与回复原文，揭晓不改变书签', async t => {
    const { page, post, profile, db, note } = await visit(t, engine);
    const { note:own } = await post('notes', { chapter:1, paragraph:3, author:'小灯', text:'我记得这把伞。' });
    db.review('notes', own.id, publish);
    note(1, 3, answer, '雾港', null, own.id, 'writer');
    await post('progress', { chapter:1, block:1, fraction:0, seenCount:2, finished:false });
    const before = (await profile()).books;
    await page.goto('/');
    await page.locator('#community').tap();
    const lounge = page.locator('.letters');
    await lounge.getByText('好一扇玻璃窗。', {exact:true}).waitFor();
    const hidden = async () => {
      const plain = await lounge.textContent();
      for (const line of [secret, ending, question, answer, own.text]) assert.ok(!plain.includes(line), '提前显示了 ' + line);
    };
    await hidden();
    await page.getByRole('button', { name:'回复我的', exact:true }).click();
    await lounge.getByText('雾港', {exact:true}).waitFor();
    await hidden();
    await lounge.locator('.sealed-note').press('Enter');
    await lounge.getByText(answer, {exact:true}).waitFor();
    assert.match(await lounge.innerText(), /作者/);
    assert.ok((await lounge.innerText()).includes(own.text));
    await page.locator('.close').click();
    await page.locator('#companions').tap();
    await page.locator('.traveller').filter({hasText:'测试旅伴'}).tap();
    await lounge.locator('.letter').waitFor();
    await hidden();
    await lounge.locator('.sealed-note').tap();
    await lounge.getByText(question,{exact:true}).waitFor();
    assert.ok((await lounge.innerText()).includes(secret));
    await lounge.locator('a.letter').tap();
    await loaded(page);
    assert.equal(await page.locator('.notes-quote-text').textContent(), secret);
    assert.match(await page.locator('.notes-list').innerText(), /作者/);
    await page.locator('.notes-quote').click();
    await page.goto('/ticket');
    assert.deepEqual((await profile()).books, before);
  });

  test(engine.name() + ' 隐藏段落图标不改变正文位置，刷新保留选择，章末仍能看讨论', async t => {
    const {page,id}=await visit(t,engine);
    await page.goto('/'+id+'.html');
    const first=page.locator('.text p').first();
    const y=(await first.boundingBox()).y;
    const marks=page.locator('.notes-mark:visible');
    assert.equal(await marks.count(),5);
    await page.locator('#layout').tap();
    await page.locator('#paragraphIcons').getByRole('button',{name:'隐藏'}).tap();
    await page.locator('#close').tap();
    assert.equal(await marks.count(),0);
    assert.equal((await first.boundingBox()).y,y);
    await page.reload();
    assert.equal(await marks.count(),0);
    await page.locator('.notes-chapter-end').tap();
    await loaded(page);
    await page.locator('#close').tap();
    await page.keyboard.press('Escape');
    await page.locator('#layout').tap();
    await page.locator('#paragraphIcons').getByRole('button',{name:'显示'}).tap();
    await page.locator('#close').tap();
    assert.equal(await marks.count(),5);
  });

  test(engine.name() + ' 段落入口不漏后文，章末和书末默认显示全章讨论', async t => {
    const { page, id } = await visit(t, engine);
    await page.goto('/' + id + '.html');
    await page.locator('.notes-mark').first().tap();
    await loaded(page);
    assert.equal(await page.getByRole('button', {name:'这段'}).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', {name:'全章'}).tap();
    const panel = page.locator('.notes-panel');
    assert.ok(!(await panel.textContent()).includes(secret), '段落选择器泄露未读原文');
    assert.ok(!(await panel.textContent()).includes(question), '提前出现了结尾讨论');
    await panel.locator('.notes-reveal').tap();
    assert.ok((await panel.innerText()).includes(question));
    await panel.getByLabel('留言章节').selectOption('2');
    await loaded(page);
    assert.ok(!(await panel.textContent()).includes(ending));
    assert.ok(!(await panel.textContent()).includes('钥匙是谁的？'));
    await page.locator('#close').click();
    for (const [selector, line] of [['.notes-chapter-end', '好一扇玻璃窗。'], ['.end-actions .notes-end', '钥匙是谁的？']]) {
      await page.locator(selector).tap();
      await loaded(page);
      assert.equal(await panel.getByRole('button', {name:'全章'}).getAttribute('aria-pressed'), 'true');
      assert.ok((await panel.locator('.notes-list').innerText()).includes(line));
      assert.ok(await panel.evaluate(el => el.querySelector('.notes-list').offsetTop < el.querySelector('.notes-form').offsetTop));
      await page.locator('#close').click();
    }
  });

  test(engine.name() + ' 作者在自己作品里回复时自动使用作品署名', async t => {
    const { page, db } = await visit(t, engine);
    await page.goto('/');
    const { submission } = await (await page.request.post('/api/submissions', {
      headers:{ Origin:new URL(page.url()).origin },
      data:{ title:'归巢', author:'归燕', cover:'city', chapterTitle:'火车', text:paragraphs.join('\n\n'), consent:true },
    })).json();
    db.review('submissions', submission.id, publish);
    const original = db.note(submission.id, { chapter:1, paragraph:1, text:question, author:'邮差' }, null, 'guest');
    db.review('notes', original.id, publish);
    await page.goto('/' + submission.id + '.html');
    await page.locator('.notes-mark').first().tap();
    await loaded(page);
    await page.locator('.notes-respond').tap();
    assert.equal(await page.locator('.notes-form input').count(), 0);
    assert.equal(await page.locator('.notes-byline').textContent(), '作者 · 归燕');
    await page.locator('.notes-form textarea').fill(answer);
    await page.locator('.notes-send').tap();
    await page.locator('.notes-feedback:not(:empty)').waitFor();
    const reply = db.press().notes[0];
    assert.deepEqual([reply.kind, reply.author, reply.replyTo, reply.status],
      ['author','归燕',original.id,'pending']);
    db.review('notes', reply.id, publish);
    await page.locator('#close').click();
    await page.locator('.notes-mark').first().tap();
    await loaded(page);
    assert.equal(await page.locator('.notes-author').innerText(), '作者');
  });
}
