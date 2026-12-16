const assert = require('node:assert/strict');
const {matrix} = require('./browser-fixture.cjs');

// 在真实站点运行脚本，仅加速浏览器时钟，时间阈值与线上一致。
const totals = db=>db.metrics.report().overall;
const later = async (p,delta)=>{ await p.clock.runFor(delta); };
const waitFor = async (p,fn)=>{
  for (let i=0;i<100;i++) {
    if (fn()) return;
    await p.waitForTimeout(30);
  }
  assert.fail('未收到预期事件');
};
matrix('拆信与有效阅读，排除自动定位、弹窗、后台和静止页面',async({db,publish,page,capture})=>{
  const text=Array.from({length:65},(_,i)=>'灯影在第 '+(i+1)+' 块石头上，一寸一寸地向前走。').join('\n\n');
  const id=publish('writer',{text});
  const p=await page();
  await p.goto('/');
  assert.equal(totals(db).letter,0);
  await p.locator('#encounter').click();
  await p.locator('#unseal').click();
  await p.locator('#unseal').click();
  await p.locator('article').first().waitFor();
  await waitFor(p,()=>totals(db).enter===1 && totals(db).unseal===1);
  assert.equal(totals(db).letter,1);
  await p.clock.install();
  await p.reload();
  await p.locator('.text p').nth(3).evaluate(el=>el.scrollIntoView());
  await later(p,62000);
  assert.equal(totals(db).effective,0);
  await p.goto('/'+id+'.html#quote-1-2');
  await p.locator('#previewBar').waitFor();
  await p.keyboard.press('PageDown');
  await later(p,65000);
  assert.equal(totals(db).effective,0);
  await p.goto('/'+id+'.html');
  await p.keyboard.press('Escape');
  await p.getByRole('button',{name:'目录',exact:true}).first().click();
  await later(p,64000);
  await p.getByRole('button',{name:'关闭',exact:true}).click();
  await p.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await later(p,64000);
  await p.evaluate(()=>{
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // WebKit 可能先更新 scrollY，再派发 scroll。等阅读器处理完真实滚动才推进时钟。
  await p.evaluate(()=>{
    const start=scrollY;
    window.readingScrolled=false;
    addEventListener('scroll',function moved(){
      if (scrollY<=start) return;
      removeEventListener('scroll',moved);
      window.readingScrolled=true;
    });
  });
  await p.mouse.move(210,500);
  await p.mouse.wheel(0,530);
  await p.waitForFunction(()=>window.readingScrolled);
  await later(p,1800);
  await capture(p,'measure-active');
  await later(p,54000);
  assert.equal(totals(db).effective,0);
  await later(p,5400);
  await waitFor(p,()=>totals(db).effective===1);
  await p.reload();
  assert.equal(totals(db).enter,1);
  assert.equal(totals(db).homeToRead.numerator,1);
},{viewports:[[390,844]]});

matrix('单屏短篇须停留满十二秒且主动完成，章节和分享拉新按人计',async({db,publish,page,capture,post})=>{
  const text='天亮后，车站只剩一盏灯。';
  const id=publish('writer',{text});
  db.allowShare('writer',id,true);
  const p=await page();
  await p.clock.install();
  await p.goto('/'+id+'.html');
  await p.locator('#finishBook').click();
  await waitFor(p,()=>totals(db).chapter===1);
  await later(p,65000);
  assert.equal(totals(db).effective,0);
  const ticket=(await (await p.request.get('/api/ticket')).json()).id;
  const {path}=await (await post(p,'/api/books/'+id+'/share',{ticket,chapter:1,paragraph:1,quote:text})).json();
  const reader=await page();
  await reader.clock.install();
  await reader.goto(path);
  await reader.locator('#openLetter').click();
  await waitFor(reader,()=>totals(db).arrival===1);
  await reader.locator('#readOriginal').click();
  await reader.locator('#readHere').waitFor();
  assert.equal(totals(db).newFromShare,0);
  await reader.locator('#readHere').click();
  await waitFor(reader,()=>totals(db).newFromShare===1);
  await later(reader,13000);
  assert.equal(totals(db).effective,0);
  await reader.locator('#finishBook').click();
  await waitFor(reader,()=>totals(db).effective===1 && totals(db).chapter===2);
  await capture(reader,'measure-short');
  assert.deepEqual(totals(db).readToEffective,{numerator:1,denominator:2});
},{viewports:[[390,844],[1440,900]]});
