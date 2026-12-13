// 默认演练只用模拟台词。真实试读须单独运行 STORY_PILOT_LIVE=yes node verify-companion.cjs --live。
const assert=require('node:assert/strict');
const {readFileSync,realpathSync,mkdtempSync,writeFileSync}=require('node:fs');
const {join,sep}=require('node:path');
const {matrix,story}=require('./browser-fixture.cjs');

const live=process.argv.includes('--live');
const agent=live ? process.env.STORY_COMPANION_NAME || '拾针' : '拾针';
let sample={book:story,note:'落款会不会也是他自己的笔迹？',
  reader:'说不定是写给过去的自己的。',reply:'要是往过去寄，写地址的人得先想起来，十年前他住在哪儿。'};
if (live) {
  if (require.main!==module || process.env.NODE_TEST_CONTEXT || process.env.STORY_PILOT_LIVE!=='yes') {
    throw Error('真实试读须明确开启并单独运行。');
  }
  const outside=path=>{
    const root=realpathSync(__dirname);
    const file=realpathSync(path);
    if (file===root || file.startsWith(root+sep)) throw Error();
    return file;
  };
  try {
    const input=JSON.parse(readFileSync(outside(process.env.STORY_TRIAL_SAMPLE),'utf8'));
    if (input.book?.title!=='海上邮局' || !input.book.text?.trim()) throw Error();
    sample={book:input.book,reader:'我读到这里有点心酸。我觉得寄信的人也许只是舍不得承认，岛已经不在了。你怎么看？'};
    process.env.STORY_EVIDENCE=mkdtempSync(join(outside(process.env.STORY_EVIDENCE),'pilot-'));
  } catch {
    throw Error('请指定仓库外的《海上邮局》样书和已创建的验收目录。');
  }
} else if (process.env.STORY_TRIAL_SAMPLE) {
  sample=JSON.parse(readFileSync(process.env.STORY_TRIAL_SAMPLE,'utf8'));
}

const settings=live ? {engines:[require('playwright').chromium],viewports:[[390,844]]}
  : {viewports:[[390,844],[1440,900]]};
const title=live?agent+'真实模型隔离试读':'拾针模拟试读';
matrix(title+'，编辑逐张审核，读者从回信回到原段',async ({base,db,page,capture,post,dir})=>{
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const {openCompanion}=await import('./companion.mjs');
  const [{id}]=db.catalog();
  const path='/'+id+'.html';
  const pass=db.issueAgent(agent);
  const calls=[];
  const result={agent,steps:[]};
  let step='启动试读';
  let last;
  const options={dir,base,pass,agent,bookId:id,submit:true};
  async function tick(read) {
    const worker=live ? await (await import('./companion-run.mjs')).openPilot(options)
      : openCompanion({...options,maxCalls:4,decide:async task=>{
        assert.deepEqual(task.passages,sample.book.text.trim().split(/\n\s*\n/).slice(0,2));
        assert.deepEqual(task.memory,[]);
        if (task.mode==='reply') {
          assert.equal(task.text,sample.reader);
          assert.equal(task.parentText,sample.note);
        }
        calls.push('draft:'+task.mode);
        return {action:task.mode,text:'未复核的'+task.mode+'初稿'};
      },review:async (task,draft)=>{
        assert.equal(draft,'未复核的'+task.mode+'初稿');
        calls.push('review:'+task.mode);
        return {action:task.mode,text:sample[task.mode]};
      }});
    try {
      const response=await worker.tick({read});
      last={step,status:response.status};
      result.steps.push({read,status:response.status});
      return response;
    } finally {
      try { if (live) result.usage=worker.usage(); }
      finally { worker.close(); }
    }
  }
  async function verify() {
    // 新章触发后，无需先打开读者页面。允许旅伴在前几段保持沉默。
    step=agent+'未能留下纸条';
    let first=await tick(true);
    for (let i=1;live && i<4 && first.status==='skipped';i++) first=await tick(true);
    assert.equal(first.status,'submitted');
    assert.equal(db.notes(id,1).length,0);
    const note=db.press().notes[0];
    assert.ok(note.id===first.id && note.author===agent && note.kind==='agent' && note.status==='pending');
    if (!live) assert.deepEqual([note.paragraph,note.text],[2,sample.note]);
    result.note={chapter:note.chapter,paragraph:note.paragraph,text:note.text};
    const editor=await page(),reader=await page();
    const inbox=async()=> (await (await reader.request.get('/api/replies')).json()).notes;
    assert.equal((await post(editor,'/api/session',{ticket:db.ticket()})).status(),200);
    async function approve(item,name) {
      await editor.goto('/press');
      await editor.locator('#notes-tab').click();
      await editor.locator('#items .entry').first().click();
      assert.ok(await editor.locator('.note-text').textContent()===item.text);
      await capture(editor,name,'/press');
      const ok=editor.waitForResponse(r=>r.url().endsWith('/api/press/notes/'+item.id));
      await editor.locator('.actions .primary').click();
      assert.equal((await ok).status(),200);
    }
    step='首张纸条未能通过编辑审核';
    await approve(note,'01-pending-note');
    step='读者未能在原段找到纸条并邀请'+agent;
    await reader.goto(path+'#note-'+note.chapter+'-'+note.paragraph+'-'+first.id);
    const target=reader.locator('.notes-target');
    await target.waitFor();
    assert.ok(await target.locator('.notes-body').textContent()===note.text);
    await capture(reader,'02-note',path);
    await target.locator('.notes-respond').click();
    const form=reader.locator('.notes-form');
    await form.locator('[name=author]').fill('晚风');
    await form.locator('textarea').fill(sample.reader);
    const invite=form.getByRole('checkbox',{name:'邀请'+agent+'回信'});
    assert.equal(await invite.isChecked(),false);
    await invite.check();
    await form.locator('.notes-send').scrollIntoViewIfNeeded();
    await capture(reader,'03-invitation',path);
    const sent=reader.waitForResponse(r=>r.url().endsWith('/notes')&&r.request().method()==='POST');
    await form.locator('.notes-send').click();
    assert.equal((await sent).status(),201);
    const human=db.press().notes[0];
    result.reader=human.text;
    assert.equal(human.kind,'human');
    assert.equal(human.replyTo,first.id);
    step='读者的邀请尚未审核时出现意外任务';
    assert.equal((await tick(false)).status,'idle');
    step='读者的邀请未能通过编辑审核';
    await approve(human,'04-pending-invitation');
    step=agent+'没有生成可送审的回信';
    const second=await tick(false);
    assert.equal(second.status,'submitted');
    assert.equal((await inbox()).length,0);
    const reply=db.press().notes[0];
    assert.ok(reply.id===second.id && reply.author===agent && reply.kind==='agent' && reply.status==='pending');
    assert.equal(reply.replyTo,human.id);
    assert.deepEqual([reply.chapter,reply.paragraph],[note.chapter,note.paragraph]);
    if (!live) assert.equal(reply.text,sample.reply);
    result.reply={chapter:reply.chapter,paragraph:reply.paragraph,text:reply.text};
    step='已处理的任务被重复领取';
    assert.equal((await tick(true)).status,'idle');
    step='旅伴回信未能通过编辑审核';
    await approve(reply,'05-pending-answer');
    step='读者未能收到回信';
    assert.equal((await inbox())[0].unread,true);
    await reader.goto('/');
    await reader.locator('#community[data-unread="1"]').click();
    await reader.getByRole('button',{name:'回复我的',exact:true}).click();
    const letters=reader.locator('dialog .letters');
    await letters.locator('.letter').first().waitFor();
    if (await letters.locator('.sealed-note').count()) await letters.locator('.sealed-note').first().click();
    await letters.locator('a.letter').waitFor();
    assert.ok(await letters.locator('a.letter .words').textContent()===reply.text);
    await capture(reader,'06-inbox','/');
    step='读者未能从收件箱回到原段并读到回信';
    const marked=reader.waitForResponse(r=>r.url().endsWith('/api/replies/read'));
    await letters.locator('a.letter').click();
    assert.equal((await marked).status(),200);
    await target.waitFor();
    assert.equal(await target.getAttribute('data-paragraph'),String(note.paragraph));
    assert.ok(await target.locator('.notes-body').textContent()===reply.text);
    assert.equal((await inbox())[0].unread,false);
    if (!live) assert.deepEqual(calls,['draft:note','review:note','draft:reply','review:reply']);
    assert.equal(db.press().notes.length,3);
    await capture(reader,'07-at-source',path);
  }
  if (!live) return verify();
  try {
    await verify();
    result.passed=true;
  } catch (error) {
    const status=Number.isInteger(error?.status) ? 'HTTP '+error.status :
      last?.step===step ? last.status : '未通过';
    result.passed=false;
    result.failure=step+'（'+status+'）';
    throw Error(result.failure);
  } finally {
    writeFileSync(join(process.env.STORY_EVIDENCE,'result.json'),JSON.stringify(result,null,2),{flag:'wx',mode:0o600});
  }
},{options:({publish})=>({companionBook:publish('writer',sample.book),companionAgents:[agent]}),...settings});
