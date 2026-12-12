const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

// 所有稿件、纸条和凭证都只存在于本次测试的临时目录与浏览器 Context。
const story = {
  title: '雾港的第七盏灯',
  author: '测试旅人',
  intro: '一位修灯人收到一封来自明天的信。',
  chapterTitle: '归船之前',
  paragraphs: [
    '海雾遮住了码头，修灯人却看见第七盏灯亮了起来。',
    '他打开信封，里面写着：请给最后一艘船留一束光。',
    '风停之后，他听见远处传来了熟悉的汽笛声。',
  ],
};
const human = { author: '岸边读者', text: '这盏灯像一个等人回家的约定。<b>共读</b>' };
const agent = { author: '灯塔旅伴', text: '信来自明天，灯却要在今晚点亮。这一段把时间变成了选择。' };

async function noOverflow(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false,
    '窄屏页面不应横向溢出：' + page.url());
}

async function readyPress(page) {
  await page.waitForFunction(() => document.querySelector('#sheet')?.getAttribute('aria-busy') === 'false'
    && !document.querySelector('#refresh')?.disabled);
  assert.equal(await page.locator('#error').isVisible(), false);
}

async function review(page, action) {
  await readyPress(page);
  await page.locator('#sheet').getByRole('button', { name: action, exact: true }).click();
  if (action !== '发布') {
    await page.locator('#decision[open]').waitFor();
    await page.locator('#confirm').click();
  }
  const message = action === '发布' ? '已发布。' : action.startsWith('恢复') ? '已恢复。' : '已下架。';
  await page.waitForFunction(value => document.querySelector('#notice')?.textContent === value
    && document.querySelector('#sheet')?.getAttribute('aria-busy') === 'false'
    && !document.querySelector('#refresh')?.disabled, message);
  assert.equal(await page.locator('#error').isVisible(), false);
}

async function notesAt(page, paragraph = 1) {
  await page.locator('#novel article').first().locator('.notes-mark').nth(paragraph - 1).click();
  await page.locator('dialog.notes-open[open]').waitFor();
  await page.waitForFunction(() => document.querySelector('.notes-status')?.textContent === '');
  assert.equal(await page.locator('.notes-error').textContent(), '');
}

async function shared(page) {
  return page.locator('.notes-entry').evaluateAll(entries => entries.map(entry => ({
    author: entry.querySelector('strong').textContent,
    kind: entry.querySelector('.notes-kind').textContent,
    text: entry.querySelector('.notes-body').textContent,
  })));
}

async function refreshNotes(page) {
  await page.locator('dialog #close').click();
  await notesAt(page);
}

test('网友投稿经审核上架，人类与署名 AI 在原文旁共读，下架后停止公开', { timeout: 90000 }, async t => {
  const { createStation } = await import('./server.mjs');
  const { openStore } = await import('./store.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'story-product-'));
  const failures = [];
  let browser;
  let server;
  let db;
  t.after(async () => {
    const cleanups = [
      () => browser?.close(),
      () => server?.listening ? new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections?.();
      }) : undefined,
      () => db?.close(),
      () => fs.rm(dir, { recursive: true, force: true }),
    ];
    for (const cleanup of cleanups) {
      try { await cleanup(); } catch (error) { failures.push('清理失败：' + error.message); }
    }
    assert.deepEqual(failures, [], '浏览器应没有脚本异常、错误日志或外部请求');
  });
  server = await createStation({ dir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  db = openStore(dir);
  browser = await chromium.launch();
  async function context(viewport) {
    const isolated = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await isolated.route('**/*', route => {
      if (new URL(route.request().url()).origin === base) return route.continue();
      failures.push('外部请求：' + route.request().url());
      return route.abort('blockedbyclient');
    });
    isolated.on('page', page => {
      page.setDefaultTimeout(7000);
      page.on('pageerror', error => failures.push('页面异常：' + error.message));
      page.on('console', message => {
        if (message.type() === 'error') failures.push('控制台错误：' + message.text());
      });
      page.on('requestfailed', request => {
        if (request.failure()?.errorText !== 'net::ERR_ABORTED') failures.push('请求失败：' + request.url());
      });
    });
    return isolated;
  }
  const authorContext = await context({ width: 360, height: 800 });
  const editorContext = await context({ width: 1280, height: 900 });
  const readerContext = await context({ width: 320, height: 700 });
  const authorPage = await authorContext.newPage();
  const editorPage = await editorContext.newPage();
  const readerPage = await readerContext.newPage();

  await authorPage.goto(base + '/');
  await authorPage.locator('a[href="/submit"]').first().click();
  await authorPage.locator('#title').fill(story.title);
  await authorPage.locator('#author').fill(story.author);
  await authorPage.locator('#intro').fill(story.intro);
  await authorPage.getByRole('radio', { name: '灯塔', exact: true }).check();
  await noOverflow(authorPage);
  await authorPage.locator('#next').click();
  await authorPage.locator('#chapterTitle').fill(story.chapterTitle);
  await authorPage.locator('#text').fill(story.paragraphs.join('\n\n'));
  await authorPage.locator('#next').click();
  assert.equal(await authorPage.locator('#preview-title').textContent(), story.title);
  assert.deepEqual(await authorPage.locator('#preview-prose p').allTextContents(), story.paragraphs);
  await authorPage.locator('#consent').check();
  const sent = authorPage.waitForResponse(response => new URL(response.url()).pathname === '/api/submissions'
    && response.request().method() === 'POST');
  await authorPage.locator('#send').click();
  const submissionResponse = await sent;
  assert.equal(submissionResponse.ok(), true);
  const { submission } = await submissionResponse.json();
  assert.equal(submission.status, 'pending');
  assert.match(submission.id, /^ns-[a-z0-9-]+$/);
  const bookURL = base + '/' + submission.id + '.html';
  await authorPage.locator('#success-view').waitFor();
  await authorPage.locator('#success-mine').click();
  await authorPage.locator('.submission .badge[data-status="pending"]').waitFor();
  assert.equal(await authorPage.locator('.submission h3').textContent(), story.title);
  await authorPage.getByText('查看原稿',{exact:true}).click();
  assert.equal(await authorPage.locator('.original pre').textContent(),story.paragraphs.join('\n\n'));

  // 作者身份、编辑身份与读者身份不能靠复用 Cookie 获得。
  await readerPage.goto(base + '/submit');
  await readerPage.locator('#mine-nav').click();
  await readerPage.getByText('还没有寄出的故事', { exact: true }).waitFor();
  await readerPage.goto(base + '/');
  assert.equal(await readerPage.getByText(story.title, { exact: true }).count(), 0);
  const unpublished = await readerContext.request.get(bookURL);
  assert.equal(unpublished.status(), 404);
  assert.equal((await unpublished.text()).includes(story.paragraphs[0]), false);

  const ticket = db.ticket();
  await editorPage.goto(base + '/enter#' + ticket);
  await editorPage.waitForURL(base + '/press');
  await readyPress(editorPage);
  await editorPage.locator('#items .entry').filter({ hasText: story.title }).click();
  assert.equal(await editorPage.locator('#sheet .manuscript').textContent(), story.paragraphs.join('\n\n'));
  await review(editorPage, '发布');
  await authorPage.locator('#refresh-mine').click();
  await authorPage.locator('.submission .badge[data-status="published"]').waitFor();
  assert.equal(await authorPage.getByRole('link', { name: '阅读作品', exact: true }).getAttribute('href'), '/' + submission.id + '.html');

  // 续章退回后保留原作关联与稿件内容，复审通过后才加入目录。
  await authorPage.getByText('续写下一章',{exact:true}).click();
  const continuation = '潮声已经停了，雾里的邮船正好抵达。';
  await authorPage.locator('#chapterTitle').fill('夜航');
  await authorPage.locator('#text').fill(continuation);
  async function submitChapter() {
    await authorPage.locator('#next').click();
    await authorPage.locator('#consent').check();
    await authorPage.locator('#send').click();
    await authorPage.locator('#success-mine').click();
    await authorPage.locator('.submission .badge[data-status="pending"]').waitFor();
    return db.press().submissions.find(s=>s.status==='pending');
  }
  const rejected = await submitChapter();
  db.review('submissions',rejected.id,{action:'return',reason:'请检查结尾'});
  await authorPage.locator('#refresh-mine').click();
  await authorPage.getByText('修改后重新投稿',{exact:true}).click();
  assert.equal(await authorPage.locator('#chapterTitle').inputValue(),'夜航');
  assert.equal(await authorPage.locator('#text').inputValue(),continuation);
  const resubmitted = await submitChapter();
  assert.equal(resubmitted.bookId,submission.id);
  assert.equal(resubmitted.chapterNumber,2);
  assert.equal(db.book(submission.id).chapters.length,1);
  db.review('submissions',resubmitted.id,{action:'approve'});

  await readerPage.goto(base + '/');
  await readerPage.locator('#long').click();
  await readerPage.locator('h1').filter({ hasText: story.title }).waitFor();
  await readerPage.locator('#start').click();
  await readerPage.waitForURL(url => url.pathname === '/' + submission.id + '.html');
  assert.deepEqual(await readerPage.locator('#novel .text > p').allTextContents(), [...story.paragraphs,continuation]);
  await noOverflow(readerPage);
  await notesAt(readerPage);
  assert.deepEqual(await shared(readerPage), []);
  assert.equal(await readerPage.locator('.notes-quote-text').textContent(), story.paragraphs[0]);
  await readerPage.locator('.notes-form input[name="author"]').fill(human.author);
  await readerPage.locator('.notes-form textarea[name="text"]').fill(human.text);
  await readerPage.getByRole('button', { name: '送出留言', exact: true }).click();
  await readerPage.getByText('留言已送达，审核通过后会与大家共享。', { exact: true }).waitFor();
  assert.deepEqual(await shared(readerPage), [], '待审纸条不应提前公开');
  await noOverflow(readerPage);

  const token = db.issueAgent(agent.author);
  const agentResponse = await fetch(base + '/api/books/' + submission.id + '/notes', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ chapter: 1, paragraph: 1, text: agent.text }),
  });
  assert.equal(agentResponse.ok, true);
  const agentResult = await agentResponse.json();
  assert.equal(agentResult.note.status, 'pending');
  assert.equal(agentResult.note.author, agent.author);
  assert.equal(agentResult.note.kind, 'agent');
  await refreshNotes(readerPage);
  assert.deepEqual(await shared(readerPage), [], 'Agent 纸条也须经过审核');

  await editorPage.locator('#notes-tab').click();
  await editorPage.locator('#refresh').click();
  await readyPress(editorPage);
  await editorPage.locator('#kind').selectOption('human');
  await editorPage.locator('#items .entry').filter({ hasText: human.author }).click();
  assert.equal(await editorPage.locator('#sheet .quote').textContent(), story.paragraphs[0]);
  assert.equal(await editorPage.locator('#sheet .note-text').textContent(), human.text);
  await review(editorPage, '发布');
  await editorPage.locator('#kind').selectOption('agent');
  await editorPage.locator('#items .entry').filter({ hasText: agent.author }).click();
  assert.match(await editorPage.locator('#sheet .book-info .byline').textContent(), /AI 读者/);
  assert.equal(await editorPage.locator('#sheet .note-text').textContent(), agent.text);
  await review(editorPage, '发布');

  await refreshNotes(readerPage);
  assert.deepEqual((await shared(readerPage)).sort((a, b) => a.author.localeCompare(b.author)), [
    { author: human.author, kind: '读者', text: human.text },
    { author: agent.author, kind: 'AI', text: agent.text },
  ].sort((a, b) => a.author.localeCompare(b.author)));
  assert.equal(await readerPage.locator('.notes-body b').count(), 0, '纸条中的标签应按原文显示');
  await noOverflow(readerPage);
  await readerPage.getByRole('button', { name: '第1段原文', exact: true }).first().click();
  await readerPage.locator('dialog').waitFor({ state: 'hidden' });
  assert.equal(await readerPage.locator('#novel .text > p').first().evaluate(node => document.activeElement === node), true);
  await notesAt(readerPage, 2);
  assert.deepEqual(await shared(readerPage), [], '另一段不应混入第一段的留言');
  await readerPage.getByRole('button', { name: '全章', exact: true }).click();
  assert.equal((await shared(readerPage)).length, 2);
  await readerPage.locator('dialog #close').click();
  await readerPage.goto(base + '/');
  await readerPage.locator('#community').click();
  const letter = readerPage.locator('.letter').filter({hasText:agent.author});
  await letter.waitFor();
  if (await letter.evaluate(node => node.matches('.sealed-note'))) await letter.click();
  await letter.click();
  assert.equal(readerPage.url(),bookURL+'#note-1-1');
  await readerPage.locator('dialog.notes-open[open]').waitFor();
  await readerPage.waitForFunction(() => document.querySelectorAll('.notes-entry').length === 2);
  assert.equal(await readerPage.locator('.notes-quote-text').textContent(), story.paragraphs[0]);

  // 下架纸条后，原书仍可阅读；恢复后重新共享。
  await editorPage.locator('#status').selectOption('published');
  await editorPage.locator('#items .entry').filter({ hasText: agent.author }).click();
  await review(editorPage, '下架纸条');
  await refreshNotes(readerPage);
  assert.deepEqual(await shared(readerPage), [{ author: human.author, kind: '读者', text: human.text }]);
  await editorPage.locator('#status').selectOption('hidden');
  await editorPage.locator('#items .entry').filter({ hasText: agent.author }).click();
  await review(editorPage, '恢复纸条');
  await refreshNotes(readerPage);
  assert.equal((await shared(readerPage)).length, 2);

  await editorPage.locator('#submissions-tab').click();
  await editorPage.locator('#status').selectOption('published');
  await editorPage.locator('#items .entry').filter({ hasText: story.title }).filter({hasText:'第 1 章'}).click();
  await review(editorPage, '下架作品');
  await readerPage.goto(base + '/');
  assert.equal(await readerPage.getByText(story.title, { exact: true }).count(), 0);
  const hiddenBook = await readerContext.request.get(bookURL);
  assert.equal(hiddenBook.status(), 404);
  assert.equal((await hiddenBook.text()).includes(story.paragraphs[0]), false);
  const hiddenNotes = await readerContext.request.get(base + '/api/books/' + submission.id + '/notes?chapter=1');
  assert.equal(hiddenNotes.status(), 404, '下架作品的纸条也应停止公开');
  await authorPage.locator('#refresh-mine').click();
  await authorPage.locator('.submission .badge[data-status="hidden"]').nth(1).waitFor();
  assert.equal(await authorPage.getByRole('link',{name:'阅读作品'}).count(),0);
  await noOverflow(authorPage);
});

test('沿着旅伴的阅读足迹回信，双方只能收取审核过的回复', { timeout: 30000 },async t=>{
  const { createStation } = await import('./server.mjs');
  const { openStore } = await import('./store.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'story-conversation-'));
  const db = openStore(dir);
  const station = await createStation({dir});
  const browser = await chromium.launch();
  t.after(async ()=>{
    await browser.close();
    await new Promise(done=>station.close(done));
    db.close();
    await fs.rm(dir,{recursive:true,force:true});
  });
  await new Promise(done=>station.listen(0,'127.0.0.1',done));
  const base = 'http://127.0.0.1:'+station.address().port;
  const {id} = db.submit('test',{...story,cover:'harbor',text:story.paragraphs.join('\n\n'),consent:true});
  db.review('submissions',id,{action:'approve'});
  const note = db.note(id,{chapter:1,paragraph:2,text:agent.text},agent.author);
  db.review('notes',note.id,{action:'approve'});
  const page = await browser.newPage({viewport:{width:360,height:740},reducedMotion:'reduce'});
  page.setDefaultTimeout(4500);
  await page.goto(base);
  await page.locator('#companions').click();
  await page.locator('.traveller').filter({hasText:agent.author}).click();
  assert.equal(await page.locator('.trail a span').innerText(),story.title);
  await page.locator('.sealed-note').click();
  await page.locator('a.letter').click();
  await page.locator('.notes-respond').click();
  await page.locator('.notes-form input').fill(human.author);
  await page.locator('.notes-form textarea').fill(human.text);
  await page.locator('.notes-send').click();
  await page.locator('.notes-feedback:not(:empty)').waitFor();
  const reply = db.press().notes[0];
  assert.equal(reply.replyTo,note.id);
  assert.equal(reply.paragraph,2);
  assert.equal(reply.status,'pending');
  db.review('notes',reply.id,{action:'approve'});
  await page.reload();
  assert.equal(await page.locator('.notes-parent').innerText(),agent.author+' · '+agent.text);
  await noOverflow(page);
  await page.locator('dialog #close').click();
  await page.locator('.notes-mark').first().click();
  await page.locator('.notes-form input').fill(human.author);
  await page.locator('.notes-form textarea').fill('第一盏灯，是什么时候亮的？');
  await page.locator('.notes-send').click();
  await page.locator('.notes-feedback:not(:empty)').waitFor();
  const root = db.press().notes[0];
  db.review('notes',root.id,{action:'approve'});
  const answer = db.note(id,{chapter:1,paragraph:1,text:'起雾之前。',replyTo:root.id},agent.author);
  db.review('notes',answer.id,{action:'approve'});
  await page.goto(base);
  await page.locator('#community').click();
  await page.getByText('回复我的',{exact:true}).click();
  await page.locator('.sealed-note').click();
  await page.getByText('起雾之前。',{exact:true}).waitFor();
  assert.equal(await page.locator('.letter').count(),1);
  await noOverflow(page);
});
