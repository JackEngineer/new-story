import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStation } from './server.mjs';
import { openStore } from './store.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'station-site-'));
  await writeFile(join(dir,'private.md'),'# 第一章 只在抽屉\n\n我的未发表私稿。');
  const shelf = join(dir,'shelf.json');
  await writeFile(shelf,JSON.stringify({books:[{id:'own',title:'抽屉里的手稿',chapters:['private.md']}]}));
  const server = await createStation({dir,shelf});
  const db = openStore(dir);
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  t.after(async () => {
    db.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{ recursive:true,force:true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (path,cookie='')=>fetch(base+path,{ headers:{cookie} });
  const post = (path,data,cookie='',headers={}) => fetch(base+path,{
    method:'POST',body:JSON.stringify(data),headers:{cookie,'Content-Type':'application/json',origin:base,...headers},
  });
  const session = async response => (await response).headers.get('set-cookie').split(';')[0];
  const editor = await session(post('/api/session',{ticket:db.ticket()}));
  return { db, base, get, post, editor, session };
}
const work = { title:'渡口</script>',author:'旅人',chapterTitle:'回信',intro:'海上的电波',cover:'harbor',
  consent:true,text:'被晨雾笼罩的港口。\n\n一个人放下了杯子。' };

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
