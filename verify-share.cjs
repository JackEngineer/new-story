const {matrix,story} = require('./browser-fixture.cjs');
const assert = require('node:assert/strict');
const {readFile,writeFile,mkdir} = require('node:fs/promises');
const {resolve,join} = require('node:path');
const {chromium,webkit} = require('playwright');

const quote='十年后的名字。', message='愿你下车时，也有一场雪在等你。';
async function saveImage(p,engine,width,name) {
  const downloading=p.waitForEvent('download');
  await p.locator('#saveLetter').click();
  const download=await downloading;
  const png=await readFile(await download.path());
  assert.match(download.suggestedFilename(),/\.png$/);
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(png.readUInt32BE(16),1080);
  assert.ok(png.readUInt32BE(20)>=1350);
  assert.ok(png.length>15000);
  if (process.env.STORY_EVIDENCE) {
    const dir=resolve(process.env.STORY_EVIDENCE,engine.name()+'-'+width);
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,name+'.png'),png);
  }
}

matrix('选句寄信、保存图片、跨浏览器拆信与回到原文',async ({db,page,publish,capture,engine,width,height,base})=>{
  const id=publish('writer',{text:story.text.replace('十年后的名字。','**'+quote+'**')});
  const p=await page();
  const firstVisit=p.waitForResponse(response=>response.url().endsWith('/progress'));
  await p.goto('/'+id+'.html');
  assert.equal(await p.locator('#shareEnd').count(),0);
  assert.ok((await firstVisit).ok());
  db.allowShare('writer',id,true);
  await p.reload();
  const ticket=(await (await p.request.get('/api/ticket')).json()).id;
  await p.locator('.text p strong').evaluate(el=>{
    const sel=getSelection(), range=document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  });
  const action=p.locator('#shareSelected');
  await action.waitFor();
  assert.ok(await action.evaluate(button=>{
    const bounds=button.getBoundingClientRect();
    const text=getSelection().getRangeAt(0).getBoundingClientRect();
    return bounds.bottom<=text.top && bounds.right<=innerWidth && bounds.height>=44;
  }),'寄信操作应在工具栏内，不遮挡所选文字');
  await capture(p,'01-选句');
  const click=locator=>width<=768?locator.tap():locator.click();
  await click(action);
  assert.equal(await p.locator('#shareQuote').inputValue(),quote);
  await p.locator('#shareMessage').fill(message);
  await capture(p,'02-寄语');
  await click(p.locator('#createLetter'));
  const link=p.locator('#letterLink');
  await link.waitFor();
  const url=await link.inputValue();
  assert.match(url,/\/share\/[a-zA-Z0-9_-]{32}$/);
  assert.ok(!url.includes(ticket));
  await capture(p,'03-分享');
  await saveImage(p,engine,width,'04-分享图');
  const errors=[];
  let reader,other;
  try {
    if (width===390) {
      other=await (engine===chromium?webkit:chromium).launch();
      reader=await other.newPage({viewport:{width,height},baseURL:base,hasTouch:true,reducedMotion:'reduce'});
      reader.setDefaultTimeout(7000);
      reader.on('pageerror',error=>errors.push(error.message));
      reader.on('request',request=>{
        if (/^https?:/.test(request.url()) && new URL(request.url()).origin!==base) errors.push('站外请求');
      });
    } else reader=await page();
    const response=await reader.goto(url);
    assert.ok(response.ok());
    const html=await response.text();
    assert.ok(!html.includes(ticket));
    assert.doesNotMatch(html,/接续码|new-story:ticket|pass_sessions|\/api\/ticket/);
    assert.ok(!(await reader.locator('body').innerText()).includes(quote));
    await capture(reader,'05-收到一封信');
    await click(reader.locator('#openLetter'));
    const body=await reader.locator('body').innerText();
    for (const part of [story.title,story.author,quote,message]) assert.ok(body.includes(part),part);
    await capture(reader,'06-拆信');
    await click(reader.locator('#readOriginal'));
    await reader.locator('#previewBar').waitFor();
    assert.equal(new URL(reader.url()).hash,'#quote-1-2');
    assert.ok((await reader.locator('[data-previewed]').innerText()).includes(quote));
    assert.deepEqual((await (await reader.request.get('/api/ticket')).json()).books,[]);
    await capture(reader,'07-查看原文');
    await click(reader.locator('#readHere'));
    await reader.waitForFunction(()=>!readingState.preview && readingState.mark?.block===2);
  } finally {
    await other?.close();
  }
  assert.deepEqual(errors,[]);
  db.allowShare('writer',id,false);
  assert.equal((await p.request.get(url)).status(),404);
  db.allowShare('writer',id,true);
  assert.equal((await p.request.get(url)).status(),404);
});

matrix('从纸条选整段、修改摘录范围、超长内容及失败重试',async ({db,page,publish,capture,width,engine})=>{
  const original='月色落在那条弯弯曲曲的小河上，'.repeat(13)+'雪地里只剩下脚印。';
  const id=publish('writer',{title:'寄给那年夏天我们没能坐上的最后一班列车'.repeat(2),text:original+'\n\n风吹过山谷。'});
  db.allowShare('writer',id,true);
  const p=await page();
  await p.goto('/'+id+'.html');
  await p.locator('.notes-mark').first().click();
  await p.locator('#shareParagraph').click();
  const create=p.locator('#createLetter');
  const field=p.locator('#shareQuote');
  assert.equal(await field.inputValue(),original);
  assert.ok(await create.isDisabled());
  await field.fill('原文中不存在的内容');
  assert.ok(await create.isDisabled());
  await field.fill(original);
  await field.evaluate(el=>{el.focus();el.setSelectionRange(0,180);});
  await p.locator('#keepSelection').click();
  assert.equal(await field.inputValue(),original.slice(0,180));
  await p.locator('#shareMessage').fill('夜车出发了。'.repeat(13));
  await p.route('**/share',r=>r.fulfill({json:{error:'暂时无法寄出'}}),{times:1});
  await create.click();
  await p.locator('#shareStatus').getByText(/暂时无法寄出/).waitFor();
  await capture(p,'08-失败重试');
  await create.click();
  await p.locator('#letterLink').waitFor();
  await saveImage(p,engine,width,'09-长摘录分享图');
  const url=await p.locator('#letterLink').inputValue();
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
  await p.locator('#copyLetter').click();
  assert.equal(await p.locator('#letterLink').evaluate(el=>el.selectionEnd-el.selectionStart),url.length);
  await p.locator('#closeShare').click();
  assert.ok(await p.locator('dialog.notes-open').isVisible());
  await p.locator('#close').click();
  await p.locator('#shareEnd').click();
  assert.equal(await field.inputValue(),'风吹过山谷。');
  db.review('submissions',id,{action:'hide'});
  assert.equal((await p.request.get(url)).status(),404);
}, {viewports:[[320,568],[1440,900]]});
