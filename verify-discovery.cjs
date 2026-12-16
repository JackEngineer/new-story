const assert = require('node:assert/strict');
const {matrix,story} = require('./browser-fixture.cjs');

const day='2027-01-10', options={clock:()=>new Date(day+'T10:00:00Z')};
const opening='收信人写的是我十年后的名字。';
const note='一座旧车站，两段相隔十年的旅程。';
function selected(db,publish) {
  const id=publish('writer',{opening});
  const second=publish('next-writer',{title:'午夜的温室',author:'枫叶',text:'那年，只有一朵花在冬天开放。\n\n它生长在午夜的温室里。'});
  db.selections.schedule(day,{date:day,bookId:id,opening,reason:note});
  return {id,second};
}

async function fits(page,primary) {
  const problems=await page.evaluate(primary=>{
    const errors=[];
    for(const el of document.querySelectorAll('#stage h1,#stage .lede:not([hidden]),#stage .kicker,#stage .choice')) {
      const css=getComputedStyle(el);
      if ((css.overflowY!=='visible' && el.scrollHeight>el.clientHeight+1) ||
          (css.overflowX!=='visible' && el.scrollWidth>el.clientWidth+1)) errors.push(el.outerHTML);
    }
    const rect=document.querySelector(primary).getBoundingClientRect();
    if (rect.bottom>innerHeight || rect.top<0 || rect.height<42) errors.push(rect.toJSON());
    if (!document.querySelector(primary).contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) errors.push('主按钮被遮挡');
    return errors;
  },primary);
  assert.deepEqual(problems,[]);
}
async function events(page) {
  await page.addInitScript(()=>{
    window.impressions=[];
    window.addEventListener('storyevent',({detail})=>{
      if (['letter','swap','unseal'].includes(detail.event)) window.impressions.push(detail);
    });
  });
}

matrix('首页先显示作品，读者自选来信后可拆信进入正文',async ({db,publish,page,capture,width})=>{
  const {id,second}=selected(db,publish);
  const p=await page();
  await events(p);
  await p.goto('/');
  const title=p.locator('#stage h1'), unseal=p.locator('#unseal');
  assert.equal(await title.innerText(),story.title);
  assert.equal(await p.locator('.editor-pick small').innerText(),note);
  assert.deepEqual(await p.evaluate(()=>impressions),[]);
  await fits(p,'#start');
  await p.locator('#encounter').click();
  assert.equal(await title.innerText(),opening);
  assert.ok(!(await p.locator('#stage').innerText()).includes(story.title));
  await fits(p,'#unseal');
  await capture(p,'01-今晚来信','/');
  await p.locator('#another-letter').click();
  assert.notEqual(await title.innerText(),opening);
  assert.deepEqual(await p.evaluate(()=>impressions),[
    {event:'letter',bookId:id},{event:'swap',bookId:second},{event:'letter',bookId:second},
  ]);
  await p.reload();
  assert.equal(await title.innerText(),story.title);
  await p.locator('#encounter').click();
  assert.equal(await title.innerText(),opening);
  const press = () => width<=768 ? unseal.tap() : p.keyboard.press('Enter');
  await press();
  assert.equal(await title.innerText(),story.title);
  assert.ok((await p.locator('.kicker').innerText()).includes(story.author));
  assert.ok((await p.locator('.lede').innerText()).includes(story.text.split('\n\n').at(-1)));
  assert.equal(await p.locator('#intro details p').textContent(),note);
  assert.ok(!(await p.locator('#stage').innerText()).includes(opening));
  assert.deepEqual(await p.evaluate(()=>impressions.at(-1)),{event:'unseal',bookId:id});
  await fits(p,'#unseal');
  await capture(p,'02-拆信','/');
  if (width<=768) {
    await p.locator('#intro summary').tap();
    assert.ok(await p.locator('#intro details p').isVisible());
    await p.locator('#intro summary').tap();
  }
  await press();
  await p.locator('#novel article').waitFor();
  assert.equal(new URL(p.url()).pathname,'/'+id+'.html');
  assert.deepEqual(await p.locator('.text p').allTextContents(),story.text.split('\n\n'));
  assert.equal(await p.evaluate(()=>readingState.preview),false);
  await capture(p,'03-从第一段阅读');
}, {options});

matrix('访客按书名或作者找书、直接选章、续读到段，收藏和阅读记录可区分',async ({publish,page,capture,width})=>{
  const text=Array.from({length:12},(_,i)=>'远航第 '+(i+1)+' 天，海上的风把最后一朵云吹到了桅杆后面。'.repeat(3)).join('\n\n');
  const id=publish('writer',{title:'北方来电',author:'风铃',text});
  for(let i=2;i<=27;i++)publish('writer',{bookId:id,chapterTitle:'海上的第 '+i+' 封信',text});
  for(let i=1;i<=7;i++)publish('another',{title:'月光小站 '+i,author:'火车司机'});
  const p=await page();
  const click=l=>width<=768 ? l.tap() : l.click();
  await p.goto('/');
  assert.equal(await p.locator('dialog[open]').count(),0);
  assert.equal(await p.locator('a[href="/press"]').count(),0);
  assert.ok((await p.locator('#searchBooks').boundingBox()).y<90);
  await click(p.locator('#myShelf'));
  await click(p.getByRole('button',{name:'去书库找书'}));
  await p.locator('#find').fill('风 铃');
  assert.equal(await p.locator('.entry:visible').count(),1);
  await click(p.getByRole('button',{name:'《北方来电》目录'}));
  await p.locator('#chapterQuery').fill('19');
  await click(p.locator('#contents button:visible'));
  assert.equal(await p.evaluate(()=>readingState.preview),false);
  assert.equal(await p.locator('#currentNumber').innerText(),'第 19 / 27 章');
  await click(p.locator('#saveBook'));
  await p.locator('#saveBook[aria-pressed=true]').waitFor();
  const paragraph=p.locator('article').nth(18).locator('.text p').nth(6);
  await paragraph.evaluate(node=>window.scrollTo(0,node.offsetTop+11));
  await p.waitForFunction(()=>readingState.mark?.chapter===19 && readingState.mark.block===7);
  const before=(await paragraph.boundingBox()).y;
  await p.keyboard.press('Escape');
  await click(p.locator('#tools a.home'));
  await p.waitForURL('**/index.html');
  assert.equal(await p.locator('#stage h1').innerText(),'北方来电');
  assert.match(await p.locator('.resume').innerText(),/第 19 章.*第 7 段/);
  await fits(p,'#start');
  await click(p.locator('#start'));
  await p.waitForURL('**/'+id+'.html#station');
  assert.ok(Math.abs((await paragraph.boundingBox()).y-before)<2);
  await p.goto('/');
  const field=p.locator('#searchBooks');
  await field.fill('没有这个作者');
  await p.locator('#searchResults [role=status]').waitFor();
  await field.fill('小站');
  await click(p.getByRole('button',{name:'查看全部 7 个结果'}));
  assert.equal(await p.locator('.entry:visible').count(),7);
  await click(p.locator('.close'));
  await click(field);
  await field.fill('《月光小站 １》');
  assert.equal(await p.locator('.match').count(),1);
  await click(p.locator('.match'));
  await p.locator('article').first().waitFor();
  assert.equal(await p.locator('#tools h1').textContent(),'月光小站 1');
  await click(p.locator('#tools a.home'));
  await p.waitForURL('**/index.html');
  await click(p.locator('#myShelf'));
  assert.equal(await p.locator('.entry:visible').count(),2);
  await click(p.locator('.shelf-filters button').filter({hasText:'收藏'}));
  assert.equal(await p.locator('.entry:visible').count(),1);
  assert.equal(await p.locator('.entry:visible b').innerText(),'北方来电');
  await capture(p,'12-筛选收藏');
  await click(p.locator('.entry:visible'));
  await p.waitForURL('**/'+id+'.html#station');
  assert.ok(Math.abs((await paragraph.boundingBox()).y-before)<2);
}, {options});

matrix('续读优先，追更从首个未读章节进入，完结后可读下一篇',async ({db,publish,page,capture})=>{
  const {id,second}=selected(db,publish);
  const p=await page();
  await p.goto('/'+id+'.html#station');
  await p.getByRole('link',{name:'返回首页'}).first().click();
  await p.waitForURL('**/index.html');
  assert.equal(await p.locator('#stage h1').innerText(),story.title);
  assert.match(await p.locator('#start').innerText(),/继续阅读/);
  await fits(p,'#start');
  await capture(p,'04-续读');
  await p.locator('#start').click();
  await p.locator('#finishBook').click();
  const follow=p.locator('#followBook');
  await p.route('**/follow',r=>r.fulfill({json:{ok:false,error:'暂时无法追更'}}),{times:1});
  await follow.click();
  await p.locator('#followBook:enabled').waitFor();
  assert.equal(await follow.getAttribute('aria-pressed'),'false');
  await follow.click();
  await p.locator('#followBook[aria-pressed=true]').waitFor();
  await capture(p,'05-已追更');
  await p.getByRole('link',{name:'返回首页'}).last().click();
  await p.waitForURL('**/index.html');
  assert.equal(await p.locator('#stage h1').innerText(),'午夜的温室');
  const ticket=await (await p.request.get('/api/ticket')).json();
  assert.equal(ticket.books.find(book=>book.id===id).following,true);
  await p.goto('/'+second+'.html#station');
  publish('writer',{bookId:id,chapterTitle:'信的背面'});
  publish('writer',{bookId:id,chapterTitle:'再一次相遇'});
  await p.getByRole('link',{name:'返回首页'}).first().click();
  await p.waitForURL('**/index.html');
  assert.equal(await p.locator('#stage h1').innerText(),'午夜的温室');
  assert.match(await p.locator('#start').innerText(),/继续阅读/);
  await fits(p,'#start');
  const update=p.locator('#browse .book-card').filter({hasText:story.title});
  assert.match(await update.innerText(),/更新 2 章.*从第 2 章/);
  await capture(p,'06-续读与追更');
  await update.click();
  await p.waitForFunction(()=>readingState.mark?.chapter===2);
  assert.equal(await p.evaluate(()=>readingState.preview),false);
  db.setComplete('writer',id,true);
  const newReader=await page();
  await newReader.goto('/'+id+'.html');
  await newReader.locator('#finishBook').click();
  const next=newReader.locator('#nextStory');
  await next.scrollIntoViewIfNeeded();
  assert.match(await next.innerText(),/午夜的温室/);
  assert.match(await next.innerText(),/枫叶/);
  assert.equal(await next.locator('span').textContent(),'那年，只有一朵花在冬天开放。');
  assert.ok(!(await newReader.locator('#followBook').isVisible()));
  await capture(newReader,'07-下一篇');
  await next.click();
  // 两篇故事都有 article。等书签保存并跳转后，再核对新书正文。
  await newReader.waitForURL(url=>url.pathname==='/'+second+'.html');
  await newReader.locator('article').first().waitFor();
  assert.equal(new URL(newReader.url()).pathname,'/'+second+'.html');
  assert.equal(await newReader.locator('.text p').first().textContent(),'那年，只有一朵花在冬天开放。');
}, {options});

matrix('封面组从同一篇作品的封面与简介进入正文',async ({db,publish,page,capture})=>{
  const {id}=selected(db,publish);
  const p=await page();
  await events(p);
  await p.goto('/');
  assert.equal(await p.locator('#stage h1').innerText(),story.title);
  assert.equal(await p.locator('#stage .lede').innerText(),story.intro);
  assert.equal(await p.locator('#encounter').isVisible(),false);
  assert.deepEqual(await p.evaluate(()=>impressions),[]);
  await fits(p,'#start');
  await capture(p,'08-封面与简介');
  await p.locator('#start').click();
  await p.locator('#novel article').waitFor();
  assert.equal(new URL(p.url()).pathname,'/'+id+'.html');
}, {options:{...options,experiment:'A'}});

matrix('空车站、单本及长书名与长句',async ({page,publish,capture})=>{
  const p=await page();
  await p.goto('/');
  assert.equal(await p.locator('#stage a[href="/submit"]').count(),1);
  await capture(p,'09-空车站');
  const title='寄给那年夏天我们没能坐上的最后一班列车'.repeat(2);
  const first='透过那班没有站名的列车最后一节车厢的玻璃'.repeat(2)+'你还看得见月亮吗？';
  const last='雪地里蜿蜒的铁轨消失在那一座沉睡的小城'.repeat(3)+'。';
  publish('writer',{opening:first,title,text:first+'\n\n'+last,author:'坐在海边等待列车的旧时光守夜人',intro:last});
  await p.reload();
  assert.equal(await p.locator('#stage h1').innerText(),title);
  await p.locator('#encounter').click();
  assert.equal(await p.locator('#stage h1').innerText(),first);
  await fits(p,'#unseal');
  await p.keyboard.press('Space');
  assert.equal(await p.locator('#stage h1').innerText(),title);
  assert.equal(await p.locator('#stage .lede').innerText(),last);
  assert.equal(await p.locator('#another-letter').count(),0);
  await fits(p,'#unseal');
  await capture(p,'10-长书名与长句');
  await p.locator('#long').click();
  await fits(p,'#start');
  await capture(p,'11-长标题选书');
}, {options});
