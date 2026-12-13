// 双浏览器、独立编辑和读者。外部样书只在本地演练，台词均为测试脚本。
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {matrix,story}=require('./browser-fixture.cjs');
const sample=process.env.STORY_TRIAL_SAMPLE ?
  JSON.parse(readFileSync(process.env.STORY_TRIAL_SAMPLE,'utf8')) : {
    book:story,
    note:'落款会不会也是他自己的笔迹？',
    reader:'说不定是写给过去的自己的。',
    reply:'要是往过去寄，写地址的人得先想起来，十年前他住在哪儿。',
  };

matrix('拾针模拟试读，编辑逐张审核，读者从回信回到原段',async ({base,db,page,capture,post,dir})=>{
  const {openCompanion}=await import('./companion.mjs');
  const [{id}]=db.catalog();
  const path='/'+id+'.html';
  const pass=db.issueAgent('拾针');
  const calls=[];
  async function tick(read) {
    const worker=openCompanion({dir,base,pass,bookId:id,submit:true,maxCalls:2,decide:async task=>{
      assert.deepEqual(task.passages,sample.book.text.trim().split(/\n\s*\n/).slice(0,2));
      assert.deepEqual(task.memory,[]);
      if (task.mode==='reply') {
        assert.equal(task.text,sample.reader);
        assert.equal(task.parentText,sample.note);
      }
      calls.push(task.mode);
      return {action:task.mode,text:sample[task.mode]};
    }});
    try { return await worker.tick({read}); }
    finally { worker.close(); }
  }

  // 新章触发后，无需先打开读者页面。
  const first=await tick(true);
  assert.equal(first.status,'submitted');
  assert.equal(db.notes(id,1).length,0);
  const editor=await page(),reader=await page();
  const inbox=async()=> (await (await reader.request.get('/api/replies')).json()).notes;
  assert.equal((await post(editor,'/api/session',{ticket:db.ticket()})).status(),200);
  async function approve(note,step) {
    await editor.goto('/press');
    await editor.locator('#notes-tab').click();
    await editor.locator('#items .entry').first().click();
    await editor.locator('.note-text').filter({hasText:note.text}).waitFor();
    await capture(editor,step,'/press');
    const ok=editor.waitForResponse(r=>r.url().endsWith('/api/press/notes/'+note.id));
    await editor.locator('.actions .primary').click();
    assert.equal((await ok).status(),200);
  }
  await approve(db.press().notes[0],'01-pending-note');
  await reader.goto(path+'#note-1-2-'+first.id);
  const target=reader.locator('.notes-target');
  await target.waitFor();
  assert.equal(await target.locator('.notes-body').innerText(),sample.note);
  await capture(reader,'02-note',path);
  await target.locator('.notes-respond').click();
  const form=reader.locator('.notes-form');
  await form.locator('[name=author]').fill('晚风');
  await form.locator('textarea').fill(sample.reader);
  await form.getByRole('checkbox',{name:'邀请拾针回信'}).check();
  await form.locator('.notes-send').scrollIntoViewIfNeeded();
  await capture(reader,'03-invitation',path);
  const sent=reader.waitForResponse(r=>r.url().endsWith('/notes')&&r.request().method()==='POST');
  await form.locator('.notes-send').click();
  assert.equal((await sent).status(),201);
  const human=db.press().notes[0];
  assert.equal(human.kind,'human');
  assert.equal(human.replyTo,first.id);
  assert.equal((await tick(false)).status,'idle');
  await approve(human,'04-pending-invitation');
  const second=await tick(false);
  assert.equal(second.status,'submitted');
  assert.deepEqual(await inbox(),[]);
  assert.equal((await tick(true)).status,'idle');
  const reply=db.press().notes[0];
  assert.equal(reply.replyTo,human.id);
  await approve(reply,'05-pending-answer');
  assert.equal((await inbox())[0].unread,true);
  await reader.goto('/');
  await reader.locator('#community[data-unread="1"]').click();
  await reader.getByRole('button',{name:'回复我的',exact:true}).click();
  const letters=reader.locator('dialog .letters');
  await letters.locator('.letter').first().waitFor();
  if (await letters.locator('.sealed-note').count()) await letters.locator('.sealed-note').first().click();
  await letters.locator('a.letter').waitFor();
  assert.ok((await letters.innerText()).includes(sample.reply));
  await capture(reader,'06-inbox','/');
  const marked=reader.waitForResponse(r=>r.url().endsWith('/api/replies/read'));
  await letters.locator('a.letter').click();
  assert.equal((await marked).status(),200);
  await target.waitFor();
  assert.equal(await target.locator('.notes-body').innerText(),sample.reply);
  assert.equal((await inbox())[0].unread,false);
  assert.deepEqual(calls,['note','reply']);
  assert.equal(db.press().notes.length,3);
  await capture(reader,'07-at-source',path);
},{options:({publish})=>({companionBook:publish('writer',sample.book)}),viewports:[[390,844],[1440,900]]});
