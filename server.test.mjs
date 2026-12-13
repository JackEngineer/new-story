import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { createStation } from './server.mjs';
import { openStore } from './store.mjs';

function httpFetch(url,options={}) {
  return new Promise((done,reject)=>{
    const req = request(url,options,res=>{
      const chunks = [];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('error',reject);
      res.on('end',()=>done(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
    });
    req.on('error',reject);
    req.end(options.body);
  });
}

async function fixture(t,origin,icp,options={}) {
  const dir = await mkdtemp(join(tmpdir(),'station-site-'));
  await writeFile(join(dir,'private.md'),'# 第一章 只在抽屉\n\n我的未发表私稿。');
  const shelf = join(dir,'shelf.json');
  await writeFile(shelf,JSON.stringify({books:[{id:'own',title:'抽屉里的手稿',chapters:['private.md']}]}));
  const db = openStore(dir);
  if (typeof options==='function') options=options(db);
  const server = await createStation({dir,icp,...options,...(origin ? {origin} : {shelf})});
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  t.after(async () => {
    db.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{ recursive:true,force:true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const siteFetch = origin ? httpFetch : fetch;
  const headers = origin ? {host:new URL(origin).host} : {};
  const get = (path,cookie='')=>siteFetch(base+path,{ headers:{cookie,...headers} });
  const post = (path,data,cookie='',headers={}) => siteFetch(base+path,{
    method:'POST',body:JSON.stringify(data),headers:{cookie,'Content-Type':'application/json',host:origin ? new URL(origin).host : new URL(base).host,origin:origin || base,...headers},
  });
  const session = async response => (await response).headers.get('set-cookie').split(';')[0];
  const editor = await session(post('/api/session',{ticket:db.ticket()}));
  return { db, base, get, post, editor, session };
}
const work = { title:'渡口</script>',author:'旅人',chapterTitle:'回信',intro:'海上的电波',cover:'harbor',
  consent:true,text:'被晨雾笼罩的港口。\n\n一个人放下了杯子。' };

test('车站、车票、投稿和编辑室共用内嵌站标',async t=>{
  const {get,editor} = await fixture(t);
  const logo = (await readFile(new URL('./logo.svg',import.meta.url),'utf8')).trim();
  for (const path of ['/','/ticket','/submit','/press']) {
    const page = await (await get(path,path==='/press' ? editor : '')).text();
    assert.ok(page.includes(logo),path);
    assert.ok(!page.includes('<!--LOGO-->'),path);
  }
});

test('站点可配置首页备案链接，未配置时不显示',async t=>{
  const site = await fixture(t,'https://story.example','鄂ICP备12345678号-1');
  const local = await fixture(t);
  assert.match(await (await site.get('/')).text(),/href="https:\/\/beian\.miit\.gov\.cn\/"[^>]*>鄂ICP备12345678号-1<\/a>/);
  assert.doesNotMatch(await (await local.get('/')).text(),/beian\.miit\.gov\.cn/);
  await assert.rejects(createStation({icp:'<script>bad()</script>'}),{status:400});
});

test('HTTPS 站点使用固定域名、Secure 主机会话，忽略代理头且拒绝跨站请求',async t=>{
  const origin = 'https://story.example';
  const {get,post,base,editor,db,session} = await fixture(t,origin);
  const requestPage = headers => httpFetch(base+'/',{headers});
  assert.equal((await get('/')).status,200);
  assert.equal((await requestPage({})).status,404);
  assert.equal((await requestPage({host:'invalid.example','x-forwarded-host':'story.example','x-forwarded-proto':'https'})).status,404);
  assert.equal((await requestPage({host:'story.example:443'})).status,404);
  assert.equal((await requestPage({host:'story.example',origin:'https://invalid.example'})).status,403);
  assert.equal((await requestPage({host:'story.example','x-forwarded-host':'invalid.example','x-forwarded-proto':'http',forwarded:'host=invalid.example;proto=http'})).status,200);
  const duplicateHost = await new Promise((done,reject)=>{
    const req = request(base,{headers:['Host','story.example','Host','invalid.example']},res=>{
      res.resume(); res.on('end',()=>done(res.statusCode));
    });
    req.on('error',reject); req.end();
  });
  assert.equal(duplicateHost,404);
  assert.match(editor,/^__Host-station_editor=/);
  const login = await post('/api/session',{ticket:db.ticket()});
  assert.match(login.headers.get('set-cookie'),/^__Host-station_editor=[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
  const writerPage = await get('/submit');
  assert.match(writerPage.headers.get('set-cookie'),/^__Host-station_writer=[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=31536000; Secure$/);
  const writer = await session(get('/submit'));
  assert.equal((await post('/api/submissions',work,writer)).status,201);
  assert.equal((await get('/api/press',editor)).status,200);
  assert.equal((await post('/api/logout',{},editor,{origin:base,'x-forwarded-proto':'https'})).status,403);
  assert.equal((await post('/api/logout',{},editor,{origin:''})).status,403);
  const logout = await post('/api/logout',{},editor);
  assert.match(logout.headers.get('set-cookie'),/^__Host-station_editor=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0; Secure$/);
  const agent = db.issueAgent('域名旅伴');
  const {id} = db.submit('sample',work);
  db.review('submissions',id,{action:'approve'});
  const note = {chapter:1,paragraph:1,text:'海风吹过书页。'};
  const agentHeaders = {host:'story.example','Content-Type':'application/json',authorization:'Bearer '+agent};
  assert.equal((await httpFetch(base+'/api/books/'+id+'/notes',{method:'POST',headers:agentHeaders,body:JSON.stringify(note)})).status,201);
  assert.equal((await httpFetch(base+'/api/books/'+id+'/notes',{method:'POST',headers:{...agentHeaders,origin:'https://invalid.example'},body:JSON.stringify(note)})).status,403);
});

test('拒绝非单一 HTTPS origin 和线上私人书架配置',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'station-origin-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for (const origin of ['', 'http://story.example', 'https://story.example/path',
    'https://story.example?x=1', 'https://story.example#x',
    'https://name:secret@story.example', 'https://story.example https://invalid.example']) {
    await assert.rejects(createStation({dir,origin}),{status:400},origin);
  }
  await assert.rejects(createStation({dir,origin:'https://story.example',shelf:'/not-read/shelf.json'}),{status:400});
});

test('管理命令按 STORY_ORIGIN 生成编辑链接且错误配置不会签发凭证',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'station-access-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const env = {...process.env,STORY_DATA:dir,STORY_PORT:'4367'};
  delete env.STORY_SHELF;
  delete env.STORY_ORIGIN;
  const run = additions => execFileSync(process.execPath,['access.mjs','editor'],{env:{...env,...additions},encoding:'utf8'});
  assert.match(run({}),/http:\/\/127\.0\.0\.1:4367\/enter#[\w-]{43}/);
  assert.match(run({STORY_ORIGIN:'https://story.example'}),/https:\/\/story\.example\/enter#[\w-]{43}/);
  for (const additions of [{STORY_ORIGIN:'http://story.example'},
    {STORY_ORIGIN:'https://story.example',STORY_SHELF:'/not-read/shelf.json'}]) {
    const result = spawnSync(process.execPath,['access.mjs','editor'],{env:{...env,...additions},encoding:'utf8'});
    assert.equal(result.status,1);
    assert.doesNotMatch(result.stdout,/enter#/);
  }
});

test('只有编辑能在站内预览私人书，私稿不进入 Agent 目录、留言或静态资源',async t=>{
  const {get,post,editor} = await fixture(t);
  const page = await get('/',editor);
  assert.match(await page.text(),/抽屉里的手稿/);
  assert.match(await (await get('/own.html',editor)).text(),/我的未发表私稿/);
  assert.doesNotMatch(await (await get('/')).text(),/抽屉里的手稿/);
  assert.deepEqual((await (await get('/api/books',editor)).json()).books,[]);
  for (const path of ['/own.html','/api/books/own','/station.sqlite','/private.md','/shelf.json','/.git/config','/server.mjs']) {
    assert.equal((await get(path)).status,404,path);
  }
  assert.equal((await get('/api/books/own/notes?chapter=1',editor)).status,404);
  assert.equal((await get('/api/press')).status,403);
  assert.equal((await post('/api/logout',{},editor)).status,200);
  assert.equal((await get('/api/press',editor)).status,403);
});

test('真实 HTTP 投稿和人机共读，只向书架与 Agent 返回审核通过的内容',async t=>{
  const {get,post,db,editor,session} = await fixture(t);
  const writer = await session(get('/submit'));
  const sent = await post('/api/submissions',work,writer);
  assert.equal(sent.status,201);
  const {submission} = await sent.json();
  const {id} = submission;
  assert.ok(!('owner' in submission));
  assert.equal((await (await get('/api/mine',writer)).json()).submissions.length,1);
  assert.deepEqual((await (await get('/api/mine')).json()).submissions,[]);
  assert.equal((await get('/'+id+'.html')).status,404);
  const url = '/api/books/'+id;
  assert.equal((await get(url)).status,404);
  const review = '/api/press/submissions/'+id;
  assert.equal((await post(review,{action:'approve'},writer)).status,403);
  assert.equal((await post(review,{action:'approve'},editor)).status,200);
  assert.equal((await (await get(url)).json()).book.chapters[0].paragraphs.length,2);
  for (const page of ['/','/'+id+'.html']) {
    const response = await get(page);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.ok(!(await response.text()).includes(work.title));
  }
  const key = db.issueAgent('巡夜燕');
  const input = {chapter:1,paragraph:1,text:'我也在等那杯茶。',author:'伪造',kind:'agent'};
  const agent = {authorization:'Bearer '+key,origin:''};
  const path = url+'/notes';
  const human = (await (await post(path,input)).json()).note;
  assert.equal(human.kind,'human');
  const ai = (await (await post(path,input,'',agent)).json()).note;
  assert.equal(ai.kind,'agent');
  assert.equal(ai.author,'巡夜燕');
  assert.deepEqual((await (await get('/api/notes')).json()).notes,[]);
  db.revokeAgent('巡夜燕');
  assert.equal((await post(path,input,'',agent)).status,401);
  assert.equal((await post('/api/press/notes/'+ai.id,{action:'approve'},editor)).status,200);
  assert.equal((await (await get(path+'?chapter=1')).json()).notes.length,1);
  assert.equal((await (await get('/api/notes')).json()).notes[0].kind,'agent');
  await post(review,{action:'hide'},editor);
  assert.equal((await get(url)).status,404);
  assert.deepEqual((await (await get('/api/notes')).json()).notes,[]);
});
test('拒绝跨站请求、非 JSON、过大请求体、无效票和无权操作',async t=>{
  const {post,editor} = await fixture(t);
  assert.equal((await post('/api/submissions',work,'',{origin:'https://invalid.example'})).status,403);
  assert.equal((await post('/api/submissions',work,'',{'Content-Type':'text/plain'})).status,415);
  assert.equal((await post('/api/submissions',{text:'w'.repeat(400000)})).status,413);
  assert.equal((await post('/api/session',{ticket:'no'})).status,403);
  assert.equal((await post('/api/submissions',null)).status,400);
  assert.equal((await post('/api/logout',{},editor,{origin:''})).status,403);
});

test('本机体验站与投稿站的编辑和作者会话分别保存',async t=>{
  const a = await fixture(t), b = await fixture(t);
  const writerA = await a.session(a.get('/submit')), writerB = await b.session(b.get('/submit'));
  assert.notEqual(writerA.split('=')[0],writerB.split('=')[0]);
  assert.notEqual(a.editor.split('=')[0],b.editor.split('=')[0]);
  const cookies = [writerB,b.editor,writerA,a.editor].join('; ');
  assert.equal((await a.post('/api/submissions',work,cookies)).status,201);
  assert.equal((await (await a.get('/api/mine',writerA)).json()).submissions.length,1);
  assert.equal((await (await b.get('/api/mine',cookies)).json()).submissions.length,0);
  assert.equal((await a.get('/api/press',cookies)).status,200);
  assert.equal((await b.get('/api/press',cookies)).status,200);
});

test('旅伴有自己的阅读路线，回复与原纸条在同一段落一起受审核',async t=>{
  const {db,get,post,base,session} = await fixture(t);
  const {id} = db.submit('sample',work);
  db.review('submissions',id,{action:'approve'});
  const path = '/api/books/'+id+'/notes';
  const key = db.issueAgent('夜燕');
  const headers = {authorization:'Bearer '+key};
  const visitor = await session(get('/submit'));
  const read = async path => (await get(path)).json();
  const replies = async () => (await (await fetch(base+'/api/replies',{headers})).json()).notes;
  const input = {chapter:1,paragraph:1,text:'我想知道，这里原来有几艘船？',author:'夜燕'};
  const ai = (await (await post(path,input,'',headers)).json()).note;
  const reply = {...input,text:'我数到了两艘。',replyTo:ai.id};
  assert.equal((await post(path,reply,visitor)).status,404);
  assert.deepEqual(await read('/api/companions'),{companions:[]});
  db.review('notes',ai.id,{action:'approve'});
  assert.equal((await post(path,{...reply,paragraph:2},visitor)).status,404);
  const answer = (await (await post(path,reply,visitor)).json()).note;
  assert.deepEqual(await replies(),[]);
  assert.equal(db.press().notes[0].parentText,input.text);
  db.review('notes',answer.id,{action:'approve'});
  assert.equal((await replies())[0].id,answer.id);
  assert.equal((await replies())[0].parentKind,'agent');
  assert.equal((await read('/api/companions')).companions[0].notes,1);
  const original = (await (await post(path,input,visitor)).json()).note;
  db.review('notes',original.id,{action:'approve'});
  const aiAnswer = (await (await post(path,{...reply,replyTo:original.id},'',headers)).json()).note;
  db.review('notes',aiAnswer.id,{action:'approve'});
  const inbox = async () => (await (await get('/api/replies',visitor)).json()).notes;
  assert.deepEqual((await inbox()).map(n=>n.id),[aiAnswer.id]);
  assert.deepEqual((await read('/api/replies')).notes,[]);
  assert.equal((await read('/api/companions?name='+encodeURIComponent('夜燕'))).notes.length,2);
  assert.deepEqual(db.noteCounts(id).map(row=>({...row})),[{chapter:1,paragraph:1,total:4}]);
  db.review('notes',ai.id,{action:'hide'});
  assert.deepEqual(await replies(),[]);
  assert.equal((await read(path+'?chapter=1')).notes.length,2);
  db.review('notes',ai.id,{action:'restore'});
  assert.equal((await replies()).length,1);
  db.revokeAgent('夜燕');
  assert.equal((await fetch(base+'/api/replies',{headers})).status,401);
  db.review('submissions',id,{action:'hide'});
  assert.deepEqual((await read('/api/companions')).companions,[]);
  assert.deepEqual(await inbox(),[]);
});

test('两台浏览器接续阅读和管理连载，撤销后旧页与 Agent 都不能改车票',async t=>{
  const {get,post,session,db,editor} = await fixture(t);
  const profile = async c => (await get('/api/ticket',c)).json();
  const a = await session(get('/submit')), b = await session(get('/submit'));
  const ticket = (await profile(a)).id, other = (await profile(b)).id;
  const result = await post('/api/submissions',{...work,ticket},a);
  const {submission:{id}} = await result.json();
  db.review('submissions',id,{action:'approve'});
  const save = '/api/books/'+id+'/shelf', progress = '/api/books/'+id+'/progress';
  const mark = {chapter:1,block:1,fraction:0.25,seenCount:1,finished:false,ticket};
  assert.equal((await post(progress,mark,b)).status,409);
  assert.equal((await post(save,{ticket,saved:true},a)).status,200);
  assert.equal((await post(progress,mark,a)).status,200);
  assert.equal((await post('/api/books/own/shelf',{ticket,saved:true},a+'; '+editor)).status,404);
  const {code} = await (await post('/api/ticket/issue',{ticket,confirm:false},a)).json();
  assert.ok(code && !(await (await get('/api/ticket',a)).text()).includes(code));
  assert.equal((await post('/api/ticket/restore',{ticket:other,code:ticket},b)).status,403);
  const restored = await session(post('/api/ticket/restore',{ticket:other,code},b));
  const remote = await profile(restored);
  assert.equal(remote.books[0].saved,true);
  assert.equal(remote.books[0].block,1);
  assert.equal(remote.submissions,1);
  assert.equal(remote.id,ticket);
  assert.equal((await profile(a)).id,ticket);
  assert.equal((await post('/api/submissions',{...work,ticket:other},restored)).status,409);
  assert.equal((await post('/api/submissions',{...work,ticket,bookId:id},restored)).status,201);
  assert.equal((await profile(a)).submissions,2);
  const key = db.issueAgent('窗边');
  const headers = {authorization:'Bearer '+key};
  assert.equal((await post(progress,mark,a,headers)).status,403);
  assert.ok(!('ticket' in (await (await get('/api/books/'+id,a)).json()).book));
  assert.equal((await post('/api/ticket/logout',{ticket},restored)).status,200);
  assert.equal((await post(progress,mark,restored)).status,409);
  assert.equal((await profile(restored)).submissions,0);
  assert.equal((await profile(a)).submissions,2);
  assert.equal((await post('/api/ticket/issue',{ticket,confirm:true},a,{origin:''})).status,403);
});

test('作者身份由车票和当前作品共同确定，完结状态可持久化且不能绕过连载约束',async t=>{
  const {db,get,post,session} = await fixture(t);
  const a = await session(get('/submit')), b = await session(get('/submit'));
  const ticket = async c => (await (await get('/api/ticket',c)).json()).id;
  const author = await ticket(a), stranger = await ticket(b);
  const {submission:{id}} = await (await post('/api/submissions',work,a)).json();
  db.review('submissions',id,{action:'approve'});
  const path = '/api/books/'+id, complete = path+'/complete';
  const note = {chapter:1,paragraph:1,kind:'author',author:'无关名',text:'这一段写的是春天。'};
  const leave = async (c,data) => (await (await post(path+'/notes',data,c)).json()).note;
  const mine = await leave(a,note);
  assert.equal(mine.kind,'author');
  assert.equal(mine.author,work.author);
  assert.equal((await leave(b,note)).kind,'human');
  assert.equal((await post(path+'/notes',{...note,author:work.author},b)).status,400);
  assert.equal((await post(complete,{ticket:stranger,complete:true},b)).status,403);
  assert.equal((await post(complete,{ticket:author,complete:true},b)).status,409);
  assert.equal((await post(complete,{ticket:author,complete:1},a)).status,400);
  const {submission:extra} = await (await post('/api/submissions',{...work,bookId:id},a)).json();
  assert.equal((await post(complete,{ticket:author,complete:true},a)).status,409);
  await post('/api/submissions/'+extra.id+'/withdraw',{ticket:author},a);
  assert.equal((await post(complete,{ticket:author,complete:true},a)).status,200);
  assert.equal((await (await get(path)).json()).book.complete,true);
  assert.equal(db.catalog()[0].complete,true);
  assert.equal((await post('/api/submissions',{...work,bookId:id},a)).status,409);
  assert.match(await (await get('/'+id+'.html',a)).text(),/"isAuthor":true/);
  assert.match(await (await get('/'+id+'.html',b)).text(),/"isAuthor":false/);
  assert.equal((await post(complete,{ticket:author,complete:false},a)).status,200);
  assert.equal(db.book(id).complete,false);
});

const landing = async response => JSON.parse((await (await response).text())
  .match(/id="catalog">([\s\S]*?)<\/script>/)[1]).community;

test('北京时间排期与选句，隐藏作品后换信，重访稳定并避开已读', async t => {
  let time = '2026-03-01T15:59:59Z';
  const {db,get,post,editor,session} = await fixture(t,undefined,undefined,{clock:()=>new Date(time)});
  const visitor = await session(get('/'));
  const home = () => landing(get('/',visitor));
  assert.deepEqual((await home()).letters,[]);
  const text = '门上有一把锁。是谁从里面锁上了门？\n\n那孩子还在等我。';
  const opening = '是谁从里面锁上了门？';
  for (const bad of ['不是原文。','从里面','门上有一把锁。是谁从里面锁上了门？那孩子还在等我。']) {
    assert.equal((await post('/api/submissions',{...work,text,opening:bad},visitor)).status,400);
  }
  const {id} = db.submit('one',{...work,text,opening});
  const b = db.submit('two',{...work,title:'航行'}).id;
  const c = db.submit('three',{...work,title:'窗台'}).id;
  const path = '/api/press/selection';
  const slot = {date:'2026-03-02',bookId:id,reason:'从一把锁猜起。',opening};
  assert.equal((await post(path,slot,editor)).status,404);
  for (const book of [id,b,c]) db.review('submissions',book,{action:'approve'});
  assert.equal((await post(path,slot,visitor)).status,403);
  for (const change of [{date:'2026-02-30'},{date:'2025-06-10'},{opening:'无关内容'}]) {
    assert.equal((await post(path,{...slot,...change},editor)).status,400);
  }
  assert.ok((await post(path,slot,editor)).ok);
  assert.ok((await post(path,{...slot,bookId:b,opening:'',date:'2026-03-01'},editor)).ok);
  assert.equal((await home()).letters[0].id,b);
  time = '2026-03-01T16:00:00Z';
  const today = await home();
  assert.equal(today.today,slot.date);
  assert.deepEqual(today.letters[0],{id,editorial:true,reason:slot.reason,opening,paragraph:1,continuation:'那孩子还在等我。'});
  assert.equal(today.letters.length,3);
  assert.equal((await home()).letters[0].id,id);
  const mark = {chapter:1,block:2,seenCount:1,fraction:1,finished:true,ticket:today.ticket};
  assert.ok((await post('/api/books/'+id+'/progress',mark,visitor)).ok);
  const next = (await home()).letters[0].id;
  assert.notEqual(next,id);
  db.review('submissions',next,{action:'hide'});
  assert.equal((await home()).letters.length,2);
  assert.ok(!(await home()).letters.some(letter=>letter.id===next));
  assert.equal((await landing(get('/'))).letters[0].id,id);
  assert.ok((await post(path,{date:slot.date,bookId:''},editor)).ok);
  assert.equal((await (await get('/api/press',editor)).json()).schedule.length,0);
});

test('作者与读者多轮往返、读回执、撤下祖先、隔离他人和追更状态',async t=>{
  const {db,get,post,session} = await fixture(t);
  const [a,r,x] = await Promise.all([1,2,3].map(()=>session(get('/submit'))));
  const read = async (path,cookie=r)=>(await (await get(path,cookie)).json());
  const profile = () => read('/api/ticket');
  const ticket=(await profile()).id;
  const {submission:{id}}=await (await post('/api/submissions',work,a)).json();
  db.review('submissions',id,{action:'approve'});
  const path='/api/books/'+id;
  for (const [op,body] of [['follow',{following:true}],['shelf',{saved:true}],['shelf',{saved:false}]]) {
    assert.ok((await post(path+'/'+op,{ticket,...body},r)).ok);
  }
  assert.equal((await profile()).books[0].following,true);
  assert.ok((await post(path+'/follow',{following:false,ticket},r)).ok);
  assert.deepEqual((await profile()).books,[]);
  const write = async (cookie,text,replyTo) => (await (await post(path+'/notes',
    {chapter:1,paragraph:1,text,replyTo,author:'山谷'},cookie)).json()).note;
  const received = async (cookie=a) => (await read('/api/notes/received',cookie)).notes;
  const root=await write(r,'那艘船呢？');
  assert.equal((await read('/api/notes/mine')).notes[0].status,'pending');
  assert.deepEqual(await received(),[]);
  db.review('notes',root.id,{action:'approve'});
  assert.equal((await received())[0].answered,false);
  assert.deepEqual(await received(x),[]);
  const reply=await write(a,'它还在雾里。',root.id);
  assert.equal(reply.kind,'author');
  assert.equal((await received())[0].awaiting,true);
  db.review('notes',reply.id,{action:'approve'});
  assert.equal((await received())[0].answered,true);
  assert.equal((await read('/api/replies')).notes[0].unread,true);
  assert.equal((await landing(get('/',r))).unread,1);
  assert.equal((await post('/api/replies/read',{id:reply.id,ticket:(await read('/api/ticket',x)).id},x)).status,404);
  assert.ok((await post('/api/replies/read',{id:reply.id,ticket},r)).ok);
  assert.equal((await read('/api/replies')).notes[0].unread,false);
  const again = await write(r,'灯还亮吗？',reply.id);
  db.review('notes',again.id,{action:'approve'});
  assert.equal((await received()).length,2);
  const last=await write(a,'只剩一盏。',again.id);
  db.review('notes',root.id,{action:'hide'});
  assert.throws(()=>db.review('notes',last.id,{action:'approve'}),{status:409});
  assert.deepEqual(await received(),[]);
  assert.deepEqual((await read('/api/replies',a)).notes,[]);
  assert.deepEqual((await read('/api/notes/mine')).notes,[]);
  db.review('notes',root.id,{action:'restore'});
  assert.equal((await received()).length,2);
  db.review('submissions',id,{action:'hide'});
  assert.deepEqual((await read('/api/notes/mine')).notes,[]);
  assert.equal((await post(path+'/follow',{following:true,ticket},r)).status,404);
});

test('摘录默认为关闭，原句与寄语受检，下架和撤权使旧链接永久失效',async t=>{
  const {db,get,post,editor,session}=await fixture(t);
  const a=await session(get('/submit')), r=await session(get('/submit'));
  const {submission:{id}}=await (await post('/api/submissions',{...work,text:'- 这封**信**来自哪里？\n\n在邮筒外的雪里。'},a)).json();
  const ticket=async cookie=>(await (await get('/api/ticket',cookie)).json()).id;
  const author=await ticket(a), reader=await ticket(r);
  const grant=enabled=>post('/api/books/'+id+'/permission',{ticket:author,enabled},a);
  const letter={ticket:reader,chapter:1,paragraph:1,quote:'这封信来自哪里？',message:'这一句让我想起你。'};
  const send=(change={},bookId=id)=>post('/api/books/'+bookId+'/share',{...letter,...change},r);
  assert.ok(!(await send()).ok);
  assert.ok(!(await send({},'own')).ok);
  assert.ok(!(await grant(true)).ok);
  db.review('submissions',id,{action:'approve'});
  assert.equal((await send()).status,403);
  assert.equal((await post('/api/books/'+id+'/permission',{ticket:reader,enabled:true},r)).status,403);
  assert.ok((await grant(true)).ok);
  assert.equal((await (await get('/api/mine',a)).json()).submissions[0].allowShare,1);
  for(const change of [{quote:'信来自山上。'},{paragraph:2},{message:'a'.repeat(81)},{message:reader},{message:a}]) {
    assert.equal((await send(change)).status,400);
  }
  const {path}=await (await send()).json();
  assert.match(path,/^\/share\/[\w-]+$/);
  const html=await (await get(path)).text();
  assert.ok(html.includes(letter.quote) && html.includes(letter.message));
  for (const value of [author,reader,a.split('=')[1],r.split('=')[1],editor.split('=')[1],'在邮筒外的雪里。']) assert.ok(!html.includes(value));
  assert.ok((await grant(false)).ok);
  assert.ok((await grant(true)).ok);
  assert.equal((await get(path)).status,404);
  const another=await (await send()).json();
  db.review('submissions',id,{action:'hide'});
  assert.ok(!(await send()).ok);
  assert.equal((await get(another.path)).status,404);
  db.review('submissions',id,{action:'restore'});
  assert.equal((await get(another.path)).status,404);
  assert.ok(!(await (await get(another.path)).text()).includes(letter.message));
});

test('拾针只在启用的作品接受真人邀请，重发同一任务不重复送审',async t=>{
  const {db,base,get,post,session,editor}=await fixture(t,undefined,undefined,db=>{
    const {id}=db.submit('owner',work);
    db.review('submissions',id,{action:'approve'});
    return {companionBook:id};
  });
  const [{id}]=db.catalog();
  const reader=await session(get('/submit'));
  const headers={authorization:'Bearer '+db.issueAgent('拾针')};
  const guest={authorization:'Bearer '+db.issueAgent('访客')};
  const path='/api/books/'+id+'/notes';
  const tasks=async (auth=headers)=>(await fetch(base+'/api/agent/tasks',{headers:auth})).json();
  const read=async ()=>(await (await get(path+'?chapter=1',reader)).json()).notes;
  const send=(data,auth=headers)=>post(path,data,'',auth);
  assert.equal((await get('/api/agent/tasks',editor)).status,401);
  assert.deepEqual(await tasks(guest),{agent:'访客',bookId:null,notes:[]});
  assert.deepEqual(await tasks({authorization:'Bearer '+db.issueAgent('阿澄')}),{agent:'阿澄',bookId:null,notes:[]});
  assert.deepEqual(await tasks(),{agent:'拾针',bookId:id,notes:[]});
  const message={chapter:1,paragraph:1,text:'这里的雾会散吗？',taskKey:'a'.repeat(64)};
  assert.equal((await send(message,guest)).status,403);
  assert.equal((await send({...message,taskKey:'无效'})).status,400);
  assert.equal((await post(path,{...message,author:'读者'},reader)).status,403);
  const first=await send(message);
  assert.equal(first.status,201);
  const {note:root}=await first.json();
  assert.equal(root.status,'pending');
  assert.deepEqual(await read(),[]);
  const retry=await send(message);
  assert.equal(retry.status,200);
  assert.deepEqual((await retry.json()).note,root);
  assert.equal((await send({...message,text:'另一句'})).status,409);
  assert.equal((await send({...message,taskKey:'b'.repeat(64),text:'谁放下了杯子？',paragraph:2})).status,409);
  assert.equal(db.press().notes.length,1);
  db.review('notes',root.id,{action:'approve'});
  assert.equal((await read())[0].canInvite,true);
  const human={author:'过客',chapter:1,paragraph:1,text:'渡轮靠岸时也许就散了。',replyTo:root.id};
  const {note:plain}=await (await post(path,human,reader)).json();
  db.review('notes',plain.id,{action:'approve'});
  assert.deepEqual((await tasks()).notes,[]);
  const reply={...message,text:'如果要等渡轮，雾散时还能见到谁呢？',taskKey:'c'.repeat(64)};
  assert.equal((await send({...reply,replyTo:plain.id})).status,409);
  const {note:invited}=await (await post(path,{...human,inviteAI:true},reader)).json();
  assert.deepEqual((await tasks()).notes,[]);
  db.review('notes',invited.id,{action:'approve'});
  assert.deepEqual((await tasks()).notes,[{id:invited.id,bookId:id,chapter:1,paragraph:1,
    text:human.text,parentText:root.text}]);
  assert.deepEqual((await tasks(guest)).notes,[]);
  const answer={...reply,replyTo:invited.id};
  const posted=await send(answer);
  assert.equal(posted.status,201);
  const {note:response}=await posted.json();
  assert.deepEqual((await tasks()).notes,[]);
  assert.equal((await send(answer)).status,200);
  assert.equal((await send({...answer,taskKey:'d'.repeat(64)})).status,409);
  assert.deepEqual((await (await get('/api/replies',reader)).json()).notes,[]);
  db.review('notes',response.id,{action:'approve'});
  assert.equal((await (await get('/api/replies',reader)).json()).notes[0].replyTo,invited.id);
});

test('四位旅伴共用每章一张主动纸条，各自只能领取和回复给自己的邀请',async t=>{
  const companionAgents=['阿澄','小满','逆风','拾针'];
  const {db,base,get,post,session}=await fixture(t,undefined,undefined,db=>{
    const {id}=db.submit('owner',work);
    db.review('submissions',id,{action:'approve'});
    return {companionBook:id,companionAgents};
  });
  const [{id}]=db.catalog();
  const reader=await session(get('/submit'));
  const path='/api/books/'+id+'/notes';
  const headers=companionAgents.map(name=>({authorization:'Bearer '+db.issueAgent(name)}));
  const tasks=async i=>{
    const result=await (await fetch(base+'/api/agent/tasks',{headers:headers[i]})).json();
    assert.deepEqual(result.roster,companionAgents);
    return result.notes;
  };
  const guest={authorization:'Bearer '+db.issueAgent('过客')};
  const inactive=await (await fetch(base+'/api/agent/tasks',{headers:guest})).json();
  assert.deepEqual(inactive,{agent:'过客',bookId:null,notes:[]});
  const position={chapter:1,paragraph:1};
  const send=(i,data)=>post(path,{...position,...data},'',headers[i]);
  const message={text:'这片雾要等多久才会散？',taskKey:'a'.repeat(64)};
  const first=await send(0,message);
  assert.equal(first.status,201);
  const {note:root}=await first.json();
  assert.equal((await send(1,{...message,paragraph:2})).status,409);
  db.review('notes',root.id,{action:'approve'});
  const ids=[];
  for (const [i,name] of companionAgents.entries()) {
    const original=i===0 ? root : db.note(id,{...position,text:'岸边的灯还亮着吗？'},name);
    if (i!==0) db.review('notes',original.id,{action:'approve'});
    const {note}=await (await post(path,{...position,replyTo:original.id,inviteAI:true,
      author:'过客',text:'我想这里还会有人回来。'},reader)).json();
    db.review('notes',note.id,{action:'approve'});
    ids.push(note.id);
  }
  const {notes}=await (await get(path+'?chapter=1',reader)).json();
  assert.equal(notes.filter(n=>n.canInvite).length,4);
  for (const i of companionAgents.keys()) {
    assert.deepEqual((await tasks(i)).map(n=>n.id),[ids[i]]);
    const answer={text:'你想到的是哪个人？',taskKey:'b'.repeat(64),replyTo:ids[i]};
    assert.equal((await send((i+1)%4,answer)).status,409);
    assert.equal((await send(i,answer)).status,201);
    assert.deepEqual(await tasks(i),[]);
  }
  db.review('submissions',id,{action:'hide'});
  const hidden=await (await fetch(base+'/api/agent/tasks',{headers:headers[0]})).json();
  assert.deepEqual(hidden,{agent:'阿澄',bookId:null,notes:[]});
});

test('自动旅伴名单只接受不重复的内置全名',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'station-agents-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for (const companionAgents of [[],null,'拾针',[''],['拾针','拾针'],['小满',' 阿澄'],['拾针，逆风'],['过客']]) {
    assert.throws(()=>openStore(dir,{companionAgents}),{status:400});
  }
  await assert.rejects(createStation({dir,companionAgents:['阿澄','阿澄']}),{status:400});
});

test('没有开启试读时现有旅伴仍可手动留言，不接受邀约和自动任务',async t=>{
  const {db,base,get,post}=await fixture(t);
  const {id}=db.submit('owner',work);
  db.review('submissions',id,{action:'approve'});
  const headers={authorization:'Bearer '+db.issueAgent('拾针')};
  const path='/api/books/'+id+'/notes';
  const message={chapter:1,paragraph:1,text:'码头上有几盏灯？'};
  const {note}=await (await post(path,message,'',headers)).json();
  db.review('notes',note.id,{action:'approve'});
  assert.equal((await (await get(path+'?chapter=1')).json()).notes[0].canInvite,undefined);
  assert.deepEqual(await (await fetch(base+'/api/agent/tasks',{headers})).json(),{agent:'拾针',bookId:null,notes:[]});
  assert.equal((await post(path,{...message,author:'读者',replyTo:note.id,inviteAI:true})).status,403);
  assert.equal((await post(path,{...message,taskKey:'f'.repeat(64)},'',headers)).status,403);
});

test('模拟旅伴的偏好与关注，去重、审核和安静阅读覆盖整条回复链',async t=>{
  const {get,post,base,db,session}=await fixture(t);
  const {id}=db.submit('owner',work);
  db.review('submissions',id,{action:'approve'});
  const r=await session(get('/submit'));
  const read=async path=>(await get(path,r)).json();
  const {id:ticket}=await read('/api/ticket');
  const roster=()=>read('/api/travellers');
  const change=values=>post('/api/travellers',{...values,ticket},r);
  const name='拾针';
  const profiles=await roster();
  assert.equal(profiles.travellers.length,4);
  assert.equal(new Set(profiles.travellers.map(x=>x.style)).size,4);
  assert.ok((await change({name,following:true})).ok);
  assert.ok((await roster()).travellers.find(x=>x.name===name).following);
  const headers={authorization:'Bearer '+db.issueAgent(name)};
  const path='/api/books/'+id+'/notes';
  const input={author:'过客',chapter:1,paragraph:1,text:'这片雾让你想起了哪里？'};
  const root=(await (await post(path,input,r)).json()).note;
  db.review('notes',root.id,{action:'approve'});
  const prompt={...input,text:'杯子还热吗？',replyTo:root.id};
  const answer=(await (await post(path,prompt,'',headers)).json()).note;
  assert.equal(answer.kind,'agent');
  assert.equal((await post(path,prompt,'',headers)).status,429);
  assert.equal((await post(path,{...input,text:'被晨雾笼罩的港口。'},'',headers)).status,400);
  assert.equal((await roster()).travellers.find(x=>x.name===name).representative,null);
  db.review('notes',answer.id,{action:'approve'});
  const next=(await (await post(path,{...input,text:'似乎还有点烫。',replyTo:answer.id},r)).json()).note;
  db.review('notes',next.id,{action:'approve'});
  const seen=(await roster()).travellers.find(x=>x.name===name);
  assert.equal(seen.representative.id,answer.id);
  assert.equal(seen.recommendation.id,id);
  assert.equal((await landing(get('/',r))).unread,1);
  assert.ok((await change({enabled:false})).ok);
  assert.equal((await landing(get('/',r))).unread,0);
  for (const suffix of ['/api/notes',path+'?chapter=1','/api/notes/mine']) {
    assert.deepEqual((await read(suffix)).notes.map(n=>n.id),[root.id]);
  }
  assert.deepEqual((await read('/api/replies')).notes,[]);
  assert.deepEqual((await read('/api/companions')).companions,[]);
  assert.equal((await (await get('/api/notes')).json()).notes.length,3);
  assert.equal((await fetch(base+'/api/travellers',{headers})).status,403);
  assert.ok((await change({enabled:true})).ok);
  assert.equal((await read('/api/replies')).notes.length,1);
  assert.ok((await change({name,following:false})).ok);
  assert.ok(!(await roster()).travellers.find(x=>x.name===name).following);
});

test('站内事件与浏览器同票，审核回信触发次日回访，旅伴、编辑和伪造事件不混入',async t=>{
  let time=new Date('2026-04-02T14:00:00Z');
  const {db,get,post,session,base,editor}=await fixture(t,undefined,undefined,{clock:()=>time,experiment:'ab'});
  const {id}=db.submit('owner',work);
  db.review('submissions',id,{action:'approve'});
  const reader=await session(get('/')), friend=await session(get('/'));
  const {variant,ticket}=await landing(get('/',reader));
  assert.ok(['A','B'].includes(variant));
  const action=(event,bookId,other={})=>post('/api/events',{event,ticket,bookId,...other},reader);
  const stats=()=>db.metrics.report({asOf:'2026-04-10'});
  assert.equal((await action('note',id)).status,400);
  assert.equal((await action('enter','own')).status,404);
  assert.equal((await action('chapter',id,{chapter:2})).status,400);
  assert.equal((await post('/api/events',{event:'home',ticket},friend)).status,409);
  const admin=await session(get('/submit'));
  const editTicket=(await landing(get('/',admin))).ticket;
  assert.ok((await post('/api/events',{event:'home',ticket:editTicket},admin+'; '+editor)).ok);
  assert.equal(stats().overall.home,0);
  assert.ok((await action('home')).ok);
  assert.ok((await action('enter',id)).ok);
  assert.ok((await action('effective',id)).ok);
  const path='/api/books/'+id;
  assert.ok((await post(path+'/follow',{ticket,following:true},reader)).ok);
  assert.ok((await post(path+'/shelf',{ticket,saved:true},reader)).ok);
  const input={chapter:1,paragraph:1,author:'乘客',text:'雾散了以后呢？'};
  const {note}=await (await post(path+'/notes',input,reader)).json();
  db.review('notes',note.id,{action:'approve'});
  const headers={authorization:'Bearer '+db.issueAgent('阿澄')};
  assert.ok((await fetch(base+path,{headers})).ok);
  const reply=await (await post(path+'/notes',{chapter:1,paragraph:1,text:'谁会最先看见岸上的人？',replyTo:note.id},'',headers)).json();
  assert.equal((await post('/api/events',{event:'home',ticket},reader,headers)).status,403);
  assert.equal(stats().overall.replied,0);
  assert.ok((await post('/api/press/notes/'+reply.note.id,{action:'approve'},editor)).ok);
  assert.equal(stats().overall.replied,1);
  assert.equal(stats().overall.replyReturn,0);
  time=new Date('2026-04-02T16:00:00Z');
  assert.equal((await landing(get('/',reader))).variant,variant);
  assert.ok((await action('home')).ok);
  const {overall,groups,agents}=stats();
  assert.deepEqual(agents,{enter:1,note:1});
  assert.equal(groups[variant].note,1);
  for (const key of ['home','enter','effective','note','follow','save','replied','replyReturn']) assert.equal(overall[key],1,key);
  assert.deepEqual(overall.nextDay,{numerator:1,denominator:1});
  assert.deepEqual(overall.crossAuthor,{numerator:0,denominator:1});
});
