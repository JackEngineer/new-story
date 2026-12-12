const assert = require('node:assert/strict');
const {matrix, story} = require('./browser-fixture.cjs');

const review = {action:'approve'};
const account = async page => (await page.request.get('/api/ticket')).json();
const replies = async page => (await (await page.request.get('/api/replies')).json()).notes;
const recent = page => page.locator('dialog .letters');
const switchTo = (page,name) => page.getByRole('button',{name,exact:true}).click();
async function checkDialog(page) {
  assert.ok(await page.locator('dialog[open]').evaluate(node=>node.scrollWidth<=node.clientWidth));
}
async function checkTarget(entry) {
  await entry.waitFor();
  assert.ok(await entry.evaluate(item=>{
    const modal = item.closest('dialog');
    const bounds = item.getBoundingClientRect();
    const top = modal.querySelector('.panel-top').getBoundingClientRect().bottom;
    return item===document.activeElement && bounds.top>=top-1 && bounds.top<modal.getBoundingClientRect().bottom;
  }),'目标纸条应获焦且未被标题栏挡住');
}

matrix('读者来信按作品、来源、答复筛选，读者只在打开回信后读到原文并接着聊',
  async ({page,db,post,capture,width})=>{
    const author = await page(), reader = await page();
    const submit = async title=>{
      const ticket=(await account(author)).id;
      const response=await post(author,'/api/submissions',{...story,title,ticket});
      assert.equal(response.status(),201);
      const {submission}=await response.json();
      db.review('submissions',submission.id,review);
      return submission.bookId;
    };
    const id=await submit(story.title);
    const other=await submit('第二封信，寄往一座没有名字也没有钟声的车站');
    const ticket=(await account(reader)).id;
    const question='十年以后，他认得自己的字吗？';
    const answer='留意下一行的雪，答案就在里面。';
    const followUp='这么说，车站那年的冬天很长。';
    const send=async text=>{
      const res=await post(reader,'/api/books/'+id+'/notes',{ticket,chapter:1,paragraph:3,author:'初雪',text});
      assert.equal(res.status(),201);
      return (await res.json()).note;
    };
    const root=await send(question);
    db.review('notes',root.id,review);
    const waiting=await send('这张纸条还在等待审核。');
    const returned=await send('这张纸条已经被退回。');
    db.review('notes',returned.id,{action:'return'});
    const companion=db.note(other,{chapter:1,paragraph:1,text:'为什么信封没有邮戳？'},'测试旅伴');
    db.review('notes',companion.id,review);
    const another=db.note(id,{chapter:1,paragraph:3,author:'晚风',text:'也许是另一趟列车。'},null,'guest');
    db.review('notes',another.id,review);

    await author.goto('/submit#mine');
    await author.getByRole('link',{name:'读者来信'}).first().click();
    const book=author.getByLabel('来信作品');
    const kind=author.getByLabel('来信人',{exact:true});
    const state=author.getByLabel('回复状态');
    const letters=recent(author);
    await letters.getByText(question,{exact:true}).waitFor();
    assert.equal(await letters.locator('.letter').count(),3);
    assert.ok(!(await letters.innerText()).includes(waiting.text));
    assert.ok(!(await letters.innerText()).includes(returned.text));
    await kind.selectOption('agent');
    assert.equal(await letters.locator('.letter').count(),1);
    assert.match(await letters.innerText(),/测试旅伴/);
    await book.selectOption(id);
    assert.equal(await letters.locator('.letter').count(),0);
    await kind.selectOption('human');
    await state.selectOption('open');
    assert.equal(await letters.locator('.letter').count(),2);
    await checkDialog(author);
    await capture(author,'mail-author-filter','/');
    await letters.locator('a.letter').filter({hasText:question}).click();
    const recipient=author.locator('.notes-target');
    await checkTarget(recipient);
    assert.equal(await recipient.locator('.notes-body').innerText(),question);
    assert.equal(await author.locator('.notes-quote-text').textContent(),story.text.split('\n\n')[2]);
    await recipient.locator('.notes-respond').click();
    assert.equal(await author.locator('.notes-form input[name="author"]').count(),0);
    assert.equal(await author.locator('.notes-context').innerText(),question);
    await author.locator('.notes-form textarea').fill(answer);
    await capture(author,'mail-author-compose','/'+id+'.html');
    await author.locator('.notes-send').click();
    await author.locator('.notes-feedback:not(:empty)').waitFor();
    const response=db.press().notes[0];
    assert.deepEqual([response.kind,response.replyTo,response.status],['author',root.id,'pending']);
    assert.deepEqual(await replies(reader),[]);
    await author.goto('/#received');
    await state.selectOption('awaiting');
    await letters.getByText(answer,{exact:true}).waitFor({state:'hidden'});
    assert.equal(await letters.locator('.letter').count(),1);
    assert.ok((await letters.innerText()).includes(question));
    db.review('notes',response.id,review);
    await author.reload();
    await state.selectOption('answered');
    await letters.getByText(question,{exact:true}).waitFor();
    assert.equal(await letters.locator('.letter').count(),1);

    await reader.goto('/');
    const feed=reader.locator('#community');
    assert.equal(await feed.getAttribute('data-unread'),'1');
    await capture(reader,'mail-reminder','/');
    await feed.click();
    await switchTo(reader,'我的纸条');
    const mine=recent(reader);
    await mine.locator('.letter').first().waitFor();
    assert.equal(await mine.locator('.letter').count(),3);
    for (const status of ['待审','已退回','已公开']) assert.ok((await mine.innerText()).includes(status));
    const pending=mine.locator('.letter').filter({hasText:'待审'});
    if (await pending.evaluate(node=>node.matches('button'))) await pending.click();
    await mine.getByText(waiting.text,{exact:true}).waitFor();
    await checkDialog(reader);
    await capture(reader,'mail-sent','/');
    await switchTo(reader,'回复我的');
    await mine.locator('.sealed-note').waitFor();
    assert.match(await mine.innerText(),/未读/);
    assert.ok(!(await mine.textContent()).includes(question));
    assert.ok(!(await mine.textContent()).includes(answer));
    assert.equal((await replies(reader))[0].unread,true);
    await capture(reader,'mail-inbox-sealed','/');
    await mine.locator('.sealed-note').press('Enter');
    assert.ok((await mine.innerText()).includes(answer));
    assert.ok(await mine.locator('a.letter').evaluate(node=>node===document.activeElement));
    assert.equal((await replies(reader))[0].unread,true);
    await capture(reader,'mail-inbox-open','/');
    if (width===320) {
      await reader.route('**/api/replies/read',r=>r.fulfill({ json:{ok:false} }),{times:1});
    }
    if (width===390) {
      // 同一段还有别的纸条，打开时若目标恰好消失，不能拿相邻留言作为已读依据。
      await reader.route('**/api/books/*/notes?chapter=1',async route=>{
        const result=await (await route.fetch()).json();
        await route.fulfill({json:{notes:result.notes.filter(note=>note.id!==response.id)}});
      },{times:1});
      await mine.locator('a.letter').click();
      await reader.getByText('这张纸条已不在这里。',{exact:true}).waitFor();
      assert.equal(await reader.locator('.notes-entry').count(),2);
      assert.equal((await replies(reader))[0].unread,true);
      await reader.getByLabel('留言段落').selectOption('2');
      assert.equal(await reader.locator('.notes-status').textContent(),'');
    }
    const marked=reader.waitForResponse(async res=>res.url().endsWith('/api/replies/read')&&
      res.status()===200&&(await res.json()).ok===true);
    if (width===390) await reader.reload();
    else await mine.locator('a.letter').press('Enter');
    const target=reader.locator('.notes-target');
    await checkTarget(target);
    if (width===320) {
      await reader.locator('.notes-read-retry').waitFor();
      assert.equal((await replies(reader))[0].unread,true);
      await reader.locator('.notes-read-retry').click();
    }
    await marked;
    assert.equal(await target.locator('.notes-body').innerText(),answer);
    assert.equal((await replies(reader))[0].unread,false);
    await checkDialog(reader);
    await capture(reader,'mail-at-source','/'+id+'.html');
    await target.locator('.notes-respond').click();
    await reader.locator('.notes-form input[name="author"]').fill('初雪');
    await reader.locator('.notes-form textarea').fill(followUp);
    await reader.locator('.notes-send').click();
    await reader.locator('.notes-feedback:not(:empty)').waitFor();
    const follow=db.press().notes[0];
    assert.deepEqual([follow.replyTo,follow.chapter,follow.paragraph,follow.status],[response.id,1,3,'pending']);
    db.review('notes',follow.id,review);
    await author.reload();
    await state.selectOption('open');
    await letters.getByText(followUp,{exact:true}).waitFor();
    assert.ok(!(await letters.locator('.words').allInnerTexts()).includes(question));
    await reader.goto('/');
    assert.equal(await feed.getAttribute('data-unread'),null);
    assert.deepEqual((await account(reader)).books,[]);
    await reader.goto('/#received');
    await reader.locator('.letters').getByText('还没有收到读者来信。',{exact:true}).waitFor();
    await capture(reader,'mail-empty','/');
  });
