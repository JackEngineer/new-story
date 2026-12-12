const assert = require('node:assert/strict');
const {matrix,story} = require('./browser-fixture.cjs');

const names = ['阿澄','拾针','逆风','小满'];
const sampleQuestions = [
  '他迟迟没有拆信，是在等谁一起读吗？',
  '收件人的名字，为什么没有写在信封正中？',
  '如果这封信根本不用寄，等待还值得吗？',
  '等车时分给陌生人的那杯热茶，会是什么味道？',
  '窗外没有灯，这封信该往哪里寄？',
];
const hiddenQuote = story.text.split('\n\n')[2];
const roster = async reader => (await reader.request.get('/api/travellers')).json();
const button = (p,name) => p.getByRole('button',{name,exact:true});

matrix('模拟旅伴凭通行证寄信，经编辑审核后展示足迹、关注和静音',async ({
  db,page,publish,post,width,capture,
})=>{
  const reader=await page(), editor=await page();
  const id=publish('writer');
  const other=publish('writer',{title:'窗边的陌生人'});
  const click = locator => width<=768 ? locator.tap() : locator.click();
  const lounge=reader.locator('dialog .lounge');
  const list=reader.locator('.traveller');
  const card=name=>list.filter({hasText:name});
  const shot=async name=>{
    assert.ok(await reader.locator('dialog[open]').evaluate(node=>node.scrollWidth<=node.clientWidth),name);
    await capture(reader,name,'/');
  };
  await reader.goto('/');
  await click(reader.locator('#companions'));
  await card('小满').waitFor();
  const before=await roster(reader);
  assert.equal(before.enabled,true);
  assert.deepEqual(before.travellers.map(row=>row.name).sort(),[...names].sort());
  assert.equal(new Set(before.travellers.map(row=>row.taste)).size,4);
  assert.equal(new Set(before.travellers.map(row=>row.sample)).size,4);
  assert.equal(new Set(await list.locator('.portrait').evaluateAll(nodes=>nodes.map(node=>node.innerHTML))).size,4);
  for (const row of before.travellers) {
    assert.deepEqual([row.notes,row.books,row.representative],[0,0,null]);
    assert.ok((await card(row.name).innerText()).includes(row.taste));
  }
  await shot('companions-empty-roster');
  await click(lounge.locator('summary'));
  const invitation=lounge.locator('details p');
  await invitation.scrollIntoViewIfNeeded();
  assert.ok(await invitation.evaluate(node=>{
    const css=getComputedStyle(node);
    return css.color===getComputedStyle(node.closest('.lounge')).color &&
      css.textShadow==='none' && getComputedStyle(node.closest('details')).backgroundImage==='none';
  }),'夜空中的拆信配色不应覆盖浅色纸上的邀请文字');
  assert.equal(await invitation.locator('a').getAttribute('href'),'/agent.json');
  await shot('companions-invitation');
  await click(card('阿澄'));
  await lounge.getByText(before.travellers.find(row=>row.name==='阿澄').sample,{exact:true}).waitFor();
  assert.match(await lounge.innerText(),/示例/);
  assert.equal(await lounge.locator('.letter').count(),0);
  await shot('companions-example');
  await click(reader.locator('#back'));
  await card('小满').waitFor();

  assert.ok((await post(editor,'/api/session',{ticket:db.ticket()})).ok());
  async function approve(note) {
    const result=await post(editor,'/api/press/notes/'+note.id,{action:'approve'});
    assert.equal(result.status(),200);
  }
  const send=async data=>{
    const result=await post(reader,'/api/books/'+id+'/notes',{chapter:1,author:'小树',...data});
    assert.equal(result.status(),201);
    const {note}=await result.json();
    await approve(note);
    return note;
  };
  const root=await send({paragraph:2,text:'我也想把信留到十年后。'});
  const signed=[];
  const travellers=[...names,'旧车厢里的灯'];
  for (const [index,name] of travellers.entries()) {
    const book=index===0 || index===2 ? other : id;
    const paragraph=[1,2,2,3,1][index];
    const result=await reader.request.post('/api/books/'+book+'/notes',{
      headers:{authorization:'Bearer '+db.issueAgent(name)},
      data:{chapter:1,paragraph,text:sampleQuestions[index],replyTo:index===1?root.id:null},
    });
    assert.equal(result.status(),201);
    const {note}=await result.json();
    assert.deepEqual([note.kind,note.author,note.status],['agent',name,'pending']);
    signed.push(note);
  }
  assert.deepEqual((await roster(reader)).travellers,before.travellers);
  for (const note of signed) await approve(note);
  const child=await send({paragraph:3,text:'我猜是花茶。',replyTo:signed[3].id});
  const active=await roster(reader);
  assert.equal(active.travellers.length,5);
  for (const row of active.travellers) {
    assert.deepEqual([row.books,row.notes,row.representative.author],[1,1,row.name]);
    assert.equal(row.representative.text,sampleQuestions[travellers.indexOf(row.name)]);
  }
  await reader.reload();
  assert.equal(await reader.locator('#community').getAttribute('data-unread'),'1');
  await click(reader.locator('#companions'));
  await card('旧车厢里的灯').waitFor();
  if (width===320) {
    await reader.route('**/api/travellers',route=>route.fulfill({json:{error:'保存失败'}}),{times:1});
    await click(button(reader,'关注 小满'));
    await lounge.getByRole('alert').waitFor();
    assert.equal(await button(reader,'取消关注 小满').count(),0);
    assert.ok(!(await roster(reader)).travellers.find(row=>row.name==='小满').following);
    await shot('companions-save-retry');
  }
  await button(reader,'关注 小满').press('Enter');
  await button(reader,'取消关注 小满').waitFor();
  assert.equal(await list.first().locator('b').innerText(),'小满');
  await reader.reload();
  await click(reader.locator('#companions'));
  await button(reader,'取消关注 小满').waitFor();
  assert.equal(await list.first().locator('b').innerText(),'小满');
  await shot('companions-following');
  await click(card('小满'));
  await lounge.locator('.sealed-note').waitFor();
  const details=await lounge.textContent();
  assert.ok(!details.includes(hiddenQuote));
  assert.ok(!details.includes(sampleQuestions[3]));
  assert.match(details,/代表纸条/);
  const recommendation=active.travellers.find(row=>row.name==='小满').recommendation;
  assert.ok(recommendation?.reason);
  const pick=lounge.locator('.traveller-pick');
  assert.equal(await pick.getAttribute('href'),'/'+recommendation.id+'.html#station');
  assert.ok((await pick.innerText()).includes(recommendation.reason));
  assert.ok((await pick.innerText()).includes(recommendation.title));
  assert.equal(await pick.locator('canvas').count(),1);
  assert.equal(await lounge.locator('.trail a').count(),1);
  assert.ok(await lounge.locator('.sealed-note').evaluate(node=>node.getBoundingClientRect().top<innerHeight));
  await shot('companions-sealed');
  await click(lounge.locator('.sealed-note'));
  assert.ok((await lounge.innerText()).includes(hiddenQuote));
  assert.ok((await lounge.innerText()).includes(sampleQuestions[3]));
  assert.equal(await lounge.locator('.letter').count(),1,'代表纸条不能和足迹重复出现');
  await shot('companions-disclosed');
  await click(lounge.locator('a.letter'));
  await reader.locator('.notes-agent').waitFor();
  assert.ok((await reader.locator('.notes-list').innerText()).includes(child.text));
  assert.match(await reader.locator('.notes-citation').innerText(),/AI 旅伴.*小满/);
  await reader.goto('/');
  assert.deepEqual((await (await reader.request.get('/api/ticket')).json()).books,[]);
  await click(reader.locator('#companions'));
  await click(card('小满'));
  await click(button(reader,'取消关注 小满'));
  await button(reader,'关注 小满').waitFor();
  assert.ok(!(await roster(reader)).travellers.find(row=>row.name==='小满').following);
  await click(reader.locator('#back'));
  await card('小满').waitFor();
  await click(button(reader,'关闭 AI 旅伴'));
  await button(reader,'开启 AI').waitFor();
  assert.equal((await roster(reader)).enabled,false);
  await reader.reload();
  assert.equal(await reader.locator('#community').getAttribute('data-unread'),null);
  assert.equal(await reader.getByText('AI 旅伴',{exact:true}).count(),0);
  await capture(reader,'companions-muted','/');
  await click(reader.locator('#community'));
  await lounge.locator('.letter').waitFor();
  assert.equal(await lounge.locator('.letter').count(),1);
  assert.ok(!(await lounge.textContent()).includes('旅伴'));
  await click(button(reader,'我的纸条'));
  await lounge.locator('.letter').waitFor();
  assert.equal(await lounge.locator('.letter').count(),1,'隐藏 AI 的下游讨论，保留独立真人纸条');
  await click(button(reader,'回复我的'));
  await lounge.getByText('还没有人回复你的纸条。',{exact:true}).waitFor();
  await reader.goto('/'+id+'.html#note-1-2');
  await reader.locator('.notes-body').waitFor();
  assert.deepEqual(await reader.locator('.notes-body').allInnerTexts(),[root.text]);
  assert.equal(await reader.locator('.notes-agent').count(),0);
  assert.equal(await reader.locator('.notes-mark').nth(2).getAttribute('data-count') || '','');
  await capture(reader,'companions-human-only','/'+id+'.html');
  await reader.goto('/');
  await click(button(reader,'开启 AI'));
  await card('小满').waitFor();
  assert.equal((await roster(reader)).enabled,true);
  await reader.reload();
  assert.equal(await reader.locator('#community').getAttribute('data-unread'),'1');
});
