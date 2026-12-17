import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { openStore } from './store.mjs';
import { createStation } from './server.mjs';
import { syncBook, watchFinals } from './local-sync.mjs';
import { positions } from './edition.mjs';
import { digest, scanManuscript } from './manuscript.mjs';

const owner='offline-listing-simulation';
const start=['雾落在湿漉漉的货架上。','渡口的灯还在亮。','小舟已经靠岸了。'];
const name='船来';
const guides=['动态账本与状态追踪','剧情进度与章纲表','伏笔与爽点回收表','热梗与喜剧包袱弹药库'];
const picture='![灯塔](../插画/灯塔.png)';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

function setup(t,withProof=false) {
  const folder=mkdtempSync(join(realpathSync(tmpdir()),'final-copy-'));
  const source=join(folder,'正式稿'), art=join(folder,'插画'), dir=join(folder,'书库');
  const control=withProof ? join(folder,'创作系统') : undefined;
  for (const path of [source,art,control].filter(Boolean)) mkdirSync(path);
  const file=join(folder,'配置.json');
  const initial=openStore(dir);
  const {id}=initial.submit(owner,{title:'等雾',author:'冬至',intro:'一只小船',cover:'tide',
    chapterTitle:name,text:start.join('\n\n'),consent:true});
  initial.review('submissions',id,{action:'approve'});
  initial.close();
  const db=openStore(dir,{localBookId:id});
  const sql=new DatabaseSync(join(dir,'station.sqlite'));
  t.after(()=>{db.close();sql.close();rmSync(folder,{recursive:true,force:true});});
  const config={id,source,art,control,baseline:digest(JSON.stringify([{title:name,paragraphs:start}]))};
  writeFileSync(file,JSON.stringify(config));
  const path=(n,v=1)=>join(source,'第'+String(n).padStart(2,'0')+'章_靠岸_v'+v+'.md');
  const write=(n,paragraphs=start,title=name,v=1)=>{
    writeFileSync(path(n,v),'# 第'+n+'章：'+title+'（v'+v+'）\n\n'+paragraphs.join('\n\n')+'\n');
  };
  function proof(n,v=1,count=4) {
    for (const guide of guides.slice(0,count)) {
      writeFileSync(join(control,guide+'_v1.md'),'# '+guide+'（截至第'+n+'章）\n核对完成 '+v+'\n');
    }
  }
  write(1);
  if (control) proof(1);
  const approve=(...chapters)=>syncBook(file,{mode:'approve',chapters});
  const resume=()=>syncBook(file,{mode:'resume'});
  const preview=()=>syncBook(file);
  return {db,id,dir,sql,file,config,folder,approve,resume,preview,write,path,proof};
}

test('首批明确确认后才能接管。新章连续追加，改名和换版本保留章号、上架时间、追更和书签',async t=>{
  const {sql,db,id,folder,write,path,approve,resume,preview}=setup(t);
  assert.equal((await resume()).state,'waiting');
  assert.equal((await preview()).state,'preview');
  assert.ok(!readdirSync(folder).includes('backups'));
  assert.equal((await approve(1)).state,'synced');
  const viewer=db.passes.identify().owner;
  db.passes.save(viewer,id,true);
  db.passes.follow(viewer,id,true);
  const progress={chapter:1,block:2,fraction:.32,finished:false,seenCount:1};
  db.passes.progress(viewer,id,progress);
  const mark=()=>db.passes.profile(viewer).books[0];
  const original=mark();
  const published=()=>sql.prepare('SELECT id,createdAt,updatedAt FROM submissions WHERE bookId=? ORDER BY chapterNumber').all(id);
  const ids=published();
  renameSync(path(1),path(1,2));
  write(1,['风吹湿了河岸。',...start],'新船来',2);
  assert.equal((await resume()).state,'waiting');
  assert.deepEqual((await preview()).revised,[1]);
  const update=await approve(1);
  assert.equal(update.bookmarks,1);
  assert.deepEqual(update.added,[]);
  assert.deepEqual(mark(),{...original,block:3});
  assert.equal(db.book(id).chapters[0].title,'新船来');
  assert.deepEqual(published(),ids);
  assert.throws(()=>db.passes.progress(viewer,id,progress),/已修订/);
  assert.throws(()=>db.note(id,{chapter:1,paragraph:2,text:'风停了',author:'冬青'}),/已修订/);
  assert.deepEqual(mark(),{...original,block:3});
  const {textVersion}=db.book(id).chapters[0];
  assert.equal(textVersion.length,64);
  db.passes.progress(viewer,id,{...progress,block:4,fraction:1,finished:true,textVersion});
  write(3,start,'回程');write(2,start,'去程');
  await assert.rejects(approve(3),/本次未确认/);
  const added=await approve(2,3);
  assert.deepEqual(added.added,[2,3]);
  assert.deepEqual(db.book(id).chapters.map(c=>c.title),['新船来','去程','回程']);
  const {saved,following,finished,count,seenCount}=mark();
  assert.deepEqual({saved,following,finished,count,seenCount},{saved:true,following:true,finished:true,count:3,seenCount:1});
  const prior=published();
  assert.equal((await approve(3)).state,'unchanged');
  assert.deepEqual(published(),prior);
  assert.equal(readdirSync(join(folder,'backups')).length,3);
  const snapshot=join(folder,'backups',added.backup);
  assert.equal(statSync(snapshot).mode & 0o777,0o600);
  const backup=new DatabaseSync(snapshot,{readOnly:true});
  try { assert.equal(backup.prepare('SELECT count(*) n FROM submissions').get().n,1); }
  finally { backup.close(); }
});

test('移动完整的纸条对话。不猜测消失的原句，恢复后仍保留审核状态',async t=>{
  const {db,id,sql,write,approve}=setup(t);
  await approve(1);
  const note={chapter:1,paragraph:2,author:'雨',text:'看见了！'};
  const first=db.note(id,note);
  db.review('notes',first.id,{action:'approve'});
  const next=db.note(id,{...note,replyTo:first.id,author:'舟',text:'我也看见了。'});
  db.review('notes',next.id,{action:'approve'});
  const pending=db.note(id,{...note,author:'雪'});
  const lines=['还是没有风。',...start];
  write(1,lines);
  assert.equal((await approve(1)).notes,3);
  assert.deepEqual(db.notes(id,1).map(n=>n.paragraph),[3,3]);
  write(1,[...lines,start[1]]);
  assert.equal((await approve(1)).unplaced,3);
  assert.deepEqual(db.notes(id,1),[]);
  assert.deepEqual(db.feed(),[]);
  assert.deepEqual(db.press().notes,[]);
  assert.throws(()=>db.review('notes',pending.id,{action:'approve'}));
  write(1,[start[0],start[2]]);
  assert.equal((await approve(1)).unplaced,3);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM local_unplaced').get().n,3);
  write(1,[...start]);
  const restored=await approve(1);
  assert.equal(restored.unplaced,0);
  assert.equal(restored.restored,3);
  assert.deepEqual(db.notes(id,1).map(n=>[n.paragraph,n.quote]),[[2,start[1]],[2,start[1]]]);
  assert.equal(db.press().notes.find(n=>n.id===pending.id).status,'pending');
});

test('漏章、重号、错号、空稿、误删、目录外文件或内嵌写作标记均不覆盖已有章节',async t=>{
  const {db,id,config,write,path,approve}=setup(t);
  write(2);await approve(1,2);
  const existing=db.book(id);
  write(2,start,name,2);
  await assert.rejects(approve(2),/多个版本/);
  unlinkSync(path(2,2));
  unlinkSync(path(2));
  await assert.rejects(approve(2),/自动删除/);
  write(3);
  await assert.rejects(approve(3),/缺少第 2 章/);
  unlinkSync(path(3));
  writeFileSync(path(2),'# 第三章：灯\n\n'+start.join('\n\n'));
  await assert.rejects(approve(2),/章号不符/);
  write(2,[]);
  await assert.rejects(approve(2),/不能为空/);
  write(2,[...start,'<!-- 这是作者提纲 -->']);
  await assert.rejects(approve(2),/内部标记/);
  write(2,[...start,'![插图](../写作笔记.png)']);
  await assert.rejects(approve(2),/超出指定目录/);
  write(2,[...start,picture]);
  await assert.rejects(approve(2),/ENOENT/);
  writeFileSync(join(config.art,'灯塔.png'),'图像写入尚未完成');
  await assert.rejects(approve(2),/插画格式/);
  unlinkSync(path(2));symlinkSync(path(1),path(2));
  await assert.rejects(approve(2),/链接/);
  assert.deepEqual(db.book(id),existing);
});

test('一次批量同步中途失败，正文、目录、书签与记录一同回滚，修复后可以重试',async t=>{
  const {db,id,sql,write,approve}=setup(t);
  await approve(1);
  const reader=db.passes.identify().owner;
  db.passes.progress(reader,id,{chapter:1,block:2,fraction:.5,finished:false,seenCount:1});
  const read=()=>[db.book(id),db.passes.profile(reader),sql.prepare('SELECT info FROM local_editions').get()];
  const previous=read();
  write(1,['前言',...start]);write(2);write(3);
  sql.exec("CREATE TRIGGER stop BEFORE INSERT ON submissions WHEN NEW.chapterNumber=3 BEGIN SELECT RAISE(ABORT,'forced'); END;");
  await assert.rejects(approve(1,2,3),/forced/);
  assert.deepEqual(read(),previous);
  sql.exec('DROP TRIGGER stop');
  assert.deepEqual((await approve(1,2,3)).added,[2,3]);
  assert.equal(db.passes.profile(reader).books[0].block,3);
});


test('四份控纲最后写齐才自动更新。停站时写的定稿下次启动补齐，不会带走之后保存的草稿', {timeout:12000},async t=>{
  const {file,db,id,config,proof,write,path,approve,resume}=setup(t,true);
  await approve(1);
  write(2);
  await assert.rejects(approve(2),/末章不一致/);
  proof(2,2,3);
  const messages=[];
  const signal=Promise.withResolvers();
  const close=await watchFinals(file,line=>{
    messages.push(line);
    if (line.startsWith('已同步')) signal.resolve();
  });
  t.after(close);
  assert.equal(db.book(id).chapters.length,1);
  assert.match(messages.at(-1),/同步暂停/);
  proof(2,2);
  await signal.promise;
  assert.equal(db.book(id).chapters.length,2);
  await close();
  write(3);
  proof(3,3);
  assert.equal(db.book(id).chapters.length,2);
  const stop=await watchFinals(file,line=>messages.push(line));
  await stop();
  assert.equal(db.book(id).chapters.length,3);
  assert.equal((await resume()).state,'unchanged');
  write(1,[...start,'另存的草稿']);
  proof(3,4,3);
  assert.equal((await resume()).state,'waiting');
  proof(3,4);
  const future=new Date(Date.now()+10000);
  utimesSync(path(1),future,future);
  assert.equal((await resume()).state,'waiting');
  assert.deepEqual(db.book(id).chapters[0].paragraphs,start);
  renameSync(config.control,config.control+'离线');
  const missing=await watchFinals(file,line=>messages.push(line));
  await missing();
  assert.match(messages.at(-1),/保留原版/);
  assert.equal(db.book(id).chapters.length,3);
});

test('当前书库、绑定和站内改动必须一致，手工编辑、非模拟作品、隐藏作品不接管',async t=>{
  const {db,id,sql,write,approve,file,config}=setup(t);
  writeFileSync(file,JSON.stringify({...config,baseline:'a'.repeat(64)}));
  await assert.rejects(approve(1),/不一致/);
  writeFileSync(file,JSON.stringify(config));
  await approve(1);
  write(2);
  sql.prepare('UPDATE submissions SET owner=?').run('other');
  await assert.rejects(approve(2),/模拟连载/);
  sql.prepare('UPDATE submissions SET owner=?').run(owner);
  db.review('submissions',id,{action:'hide'});
  await assert.rejects(approve(2),/模拟连载/);
  db.review('submissions',id,{action:'restore'});
  db.setComplete(owner,id,true);
  await assert.rejects(approve(2),/已完结/);
  db.setComplete(owner,id,false);
  sql.prepare('UPDATE submissions SET text=?').run('站内有人改过稿，需先核对。');
  await assert.rejects(approve(2),/不一致/);
  assert.equal(db.book(id).chapters[0].paragraphs[0],'站内有人改过稿，需先核对。');
});

test('保留寄出的原文摘录，无法定位时整批停止',async t=>{
  const {db,id,write,approve}=setup(t);
  await approve(1);
  db.sharing.permission(owner,id,true);
  const {path}=db.sharing.create(id,{chapter:1,paragraph:2,quote:'渡口的灯'});
  const code=path.split('/').at(-1);
  write(1,['河面静下来了。',...start]);
  await approve(1);
  assert.equal(db.sharing.read(code).paragraph,3);
  write(1,[start[0],start[2]]);
  await assert.rejects(approve(1),/已有摘录/);
  assert.equal(db.sharing.read(code).quote,'渡口的灯');
});

test('只提供当前这本书引用的插画，正文与纸条分版，公网启动拒用本机书库',async t=>{
  const {id,config,dir,write,approve,db}=setup(t);
  writeFileSync(join(config.art,'灯塔.png'),png);
  write(1,[start[0],picture,...start.slice(1)]);
  await approve(1);
  const server=await createStation({dir,localBookId:id});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  const base='http://127.0.0.1:'+server.address().port;
  const get=path=>fetch(base+path);
  const api='/api/books/'+id;
  const resource=api+'/illustrations/'+digest(png);
  const resp=await get(resource);
  assert.equal(resp.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await resp.arrayBuffer()),png);
  const page=await get('/'+id+'.html');
  assert.ok(page.headers.get('content-security-policy').includes("img-src 'self'"));
  assert.ok((await page.text()).includes("img-src 'self'"));
  const result=await (await get(api)).json();
  assert.deepEqual(result.book.chapters[0].paragraphs,start);
  assert.equal(result.book.chapters[0].images[0].after,1);
  assert.ok(!JSON.stringify(result).includes(config.art));
  assert.ok(!JSON.stringify(result).includes('stamp'));
  assert.equal((await get(resource.replace(id,'unrelated'))).status,404);
  assert.equal((await get(api+'/illustrations/'+'0'.repeat(64))).status,404);
  write(1,['风已停了。',...start]);
  await approve(1);
  assert.equal((await get(resource)).status,404);
  const {textVersion}=db.book(id).chapters[0];
  const path=api+'/notes?chapter=1';
  assert.equal((await get(path)).status,409);
  assert.equal((await get(path+'&version='+textVersion)).status,200);
  await assert.rejects(createStation({dir,localBookId:id,origin:'https://example.org'}),/本机读者站/);
  await assert.rejects(createStation({dir,origin:'https://example.org'}),/不能用于公网/);
  await assert.rejects(createStation({dir,localBookId:id,shelf:'other'}),/本机读者站/);
});

test('卷名、中文章号、版本变动和已核准的重复标题，正文有变化则重新复核',async t=>{
  const {config,path}=setup(t);
  const duplicate='# 第一章：靠岸（v1）';
  const input=header=>'# 第一卷 渡口\n\n# 第一章：船来（v1）\n\n'+header+'\n\n'+start.join('\n\n');
  writeFileSync(path(1),input(duplicate));
  await assert.rejects(scanManuscript(config),/重复标题/);
  config.omitHeading={1:digest(duplicate)};
  const [part]=(await scanManuscript(config)).chapters;
  assert.equal(part.volume,'第一卷 渡口');
  assert.equal(part.title,'船来');
  assert.deepEqual(part.paragraphs,start);
  writeFileSync(path(1),input(duplicate+'新'));
  await assert.rejects(scanManuscript(config),/重复标题/);
});

test('段落改写会按附近原文为书签找位置，纸条只接受精确且唯一的原句',()=>{
  const changed='每次退潮以后就能看见那艘船的影子。';
  const before=[...start,changed,'雨','雨','停了'];
  const after=['新开头',...start,changed.slice(0,14),'尾段','雨','雨','停了'];
  const {bookmark,exact}=positions(before,after);
  assert.equal(bookmark(0),0);
  assert.equal(exact(4),0);
  assert.equal(bookmark(4),5);
  assert.equal(exact(5),0);
  assert.equal(bookmark(6),8);
  assert.equal(exact(7),9);
});


test('新章不能夹带未定稿的旧章修改，章纲确认清单齐全后才整批更新',async t=>{
  const {db,id,write,config,approve,proof,resume,path}=setup(t,true);
  await approve(1);
  write(2);
  write(1,['一只纸船开始漂流。',...start]);
  proof(2,2);
  const guide=join(config.control,guides[1]+'_v1.md');
  const content=readFileSync(guide,'utf8');
  assert.equal((await resume()).state,'waiting');
  writeFileSync(guide,content+'本次定稿章号 2\n');
  assert.equal((await resume()).state,'waiting');
  await assert.rejects(approve(2),/另有本次未确认的章节/);
  assert.deepEqual(db.book(id).chapters[0].paragraphs,start);
  assert.equal(db.book(id).chapters.length,1);
  writeFileSync(guide,content+'本次定稿章号 1、2\n');
  assert.equal((await resume()).state,'synced');
  assert.equal(db.book(id).chapters.length,2);
  assert.equal(db.book(id).chapters[0].paragraphs.length,4);
  await assert.rejects(approve(3),/指定本次/);
  writeFileSync(path(2),'# 第2章：改稿（v5）\n\n'+start.join('\n\n'));
  await assert.rejects(approve(2),/版本不符/);
});

test('手动确认与自动同步同时处理同一批定稿，只追加一次',async t=>{
  const {db,id,write,approve,proof,resume}=setup(t,true);
  await approve(1);
  write(2);
  proof(2,2);
  const results=await Promise.all([approve(2),resume()]);
  assert.deepEqual(results.map(r=>r.state).sort(),['synced','unchanged']);
  assert.equal(db.book(id).chapters.length,2);
});
