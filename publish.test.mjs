import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { hash,openStore } from './store.mjs';
import { createStation } from './server.mjs';
import { publish,revisionOf } from './publish.mjs';
import { approvedCopy,sendEdition } from './online-sync.mjs';
import { syncBook } from './local-sync.mjs';

test('仅传定稿。公网首次上架、增量换稿、插画、断线重试、续读和防止旧版覆盖',async t=>{
  const site=mkdtempSync(join(realpathSync(tmpdir()),'edition-'));
  const dir=join(site,'书库'), remote=join(site,'remote'), source=join(site,'稿'), art=join(site,'图');
  const config=join(site,'sync.json');
  const db=openStore(dir),live=openStore(remote);
  t.after(()=>{db.close();live.close();rmSync(site,{recursive:true,force:true});});
  for(const path of [source,art,join(remote,'illustrations')])mkdirSync(path);
  const lines=['北边有一片蓝色的云。','船上的灯一盏一盏地亮起来。'];
  const {id}=db.submit('offline-listing-simulation',{title:'航线',author:'夏风',intro:'船上有灯',cover:'tide',
    chapterTitle:'蓝色的云',text:lines.join('\n\n'),consent:true});
  db.review('submissions',id,{action:'approve'});
  const cfg={id,source,art,baseline:revisionOf([{title:'蓝色的云',paragraphs:lines}])};
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  writeFileSync(join(art,'灯.png'),png);
  const write=parts=>writeFileSync(join(source,'第1章_云_v1.md'),['# 第1章 蓝色的云',...parts].join('\n\n'));
  write([lines[0],'![灯](../图/灯.png)',lines[1]]);
  writeFileSync(config,JSON.stringify(cfg));
  await syncBook(config,{mode:'approve',chapters:[1]});
  assert.equal(await sendEdition(config),undefined);
  const initial=revisionOf(approvedCopy(dir,id));
  cfg.publication={bookId:id,title:'航线',host:'fiction',initial};
  writeFileSync(config,JSON.stringify(cfg));
  let count=0,lost=false;
  const send=async(host,cmd,data)=>{
    assert.equal(host,'fiction');
    assert.ok(cmd.includes('cd /opt/new-story/current && ') && cmd.includes('node publish.mjs '));
    if(Buffer.isBuffer(data)){
      const key=hash(data);
      writeFileSync(join(remote,'illustrations',key),data);
      return {key};
    }
    assert.ok(!/owner|baseline|稿件|控纲|ledgers|stamp|读者私信/.test(data));
    count++;
    const result=publish(remote,JSON.parse(data),cmd.endsWith('--first'));
    if(lost) throw Error('回执丢失');
    return result;
  };
  await assert.rejects(sendEdition(config,{send}),/首次|首批/);
  await sendEdition(config,{first:true,send});
  const user=live.passes.identify().owner;
  const chapter=live.book(id).chapters[0];
  live.passes.progress(user,id,{chapter:1,block:2,fraction:.3,finished:false,seenCount:1,textVersion:chapter.textVersion});
  const note=live.note(id,{chapter:1,paragraph:2,text:'读者私信',author:'云',textVersion:chapter.textVersion});
  live.review('notes',note.id,{action:'approve'});
  write(['这是草稿。',...lines]);
  assert.ok((await sendEdition(config,{send})).unchanged);
  assert.equal(count,1);
  write(['又起了风。',...lines]);
  writeFileSync(join(source,'第2章_夜_v1.md'),'# 第2章 夜航\n\n船越过了一座狭窄的石桥。');
  await syncBook(config,{mode:'approve',chapters:[1,2]});
  lost=true;
  await assert.rejects(sendEdition(config,{send}),/丢失/);
  lost=false;
  assert.ok((await sendEdition(config,{send})).unchanged);
  assert.equal(live.book(id).chapters.length,2);
  assert.equal(live.passes.profile(user).books[0].block,3);
  assert.equal(live.notes(id,1)[0].paragraph,3);
  const book=approvedCopy(dir,id);
  book.chapters[0].title='重写';
  assert.throws(()=>publish(remote,{book,parent:initial,revision:revisionOf(book)}),/线上版本/);
  assert.equal(live.book(id).chapters[0].title,'蓝色的云');
  assert.ok(readFileSync(join(site,'公网回执.json'),'utf8').includes(revisionOf(approvedCopy(dir,id))));
  cfg.control=join(site,'创作系统');
  mkdirSync(cfg.control);
  writeFileSync(config,JSON.stringify(cfg));
  writeFileSync(join(source,'第3章_云_v1.md'),'# 第3章 归航\n\n北边又飘来了一朵新的云。');
  for(const name of ['动态账本与状态追踪','剧情进度与章纲表','伏笔与爽点回收表','热梗与喜剧包袱弹药库']){
    writeFileSync(join(cfg.control,name+'_v1.md'),'# 截至第3章\n');
  }
  assert.equal((await syncBook(config,{mode:'resume'})).state,'waiting');
  writeFileSync(join(cfg.control,'剧情进度与章纲表_v1.md'),'# 截至第3章\n本次定稿章号 3\n');
  assert.equal((await syncBook(config,{mode:'resume'})).state,'synced');
  assert.deepEqual((await sendEdition(config,{send})).added,[3]);
  assert.equal(live.book(id).chapters.length,3);
});

test('正常站点仅开放已上架的插画，缺图或下架后不可见',async t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'edition-'));
  const db=openStore(dir);
  const server=await createStation({dir});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    await new Promise(done=>{server.close(done);server.closeAllConnections();});
    db.close();rmSync(dir,{recursive:true,force:true});
  });
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const id='ns-11111111-1111-4111-8111-111111111111',key=hash(bytes);
  const book={id,title:'云',intro:'山海',author:'林',cover:'tide',chapters:[{number:1,title:'渡口',paragraphs:['海面泛起了细碎的白光。'],
    images:[{after:1,alt:'云',type:'png',hash:key,width:1,height:1}]}]};
  const packet={book,revision:revisionOf(book),parent:null};
  assert.throws(()=>publish(dir,packet,true));
  assert.equal(db.catalog().length,0);
  mkdirSync(join(dir,'illustrations'));
  writeFileSync(join(dir,'illustrations',key),bytes);
  const base='http://127.0.0.1:'+server.address().port;
  const url=base+'/api/books/'+id+'/illustrations/'+key;
  assert.equal((await fetch(url)).status,404);
  const webp=Buffer.from('UklGRioAAABXRUJQVlA4TB0AAAAv38FPAAdQ5x52vf8BAUnS//9kRP8z/vOf//xfYAA=','base64');
  const file=join(dir,'illustrations',key+'-480.webp');
  const ack=execFileSync(process.execPath,['publish.mjs',dir,'--image',hash(webp),key,'480'],{input:webp});
  assert.equal(JSON.parse(ack).key,hash(webp));
  assert.deepEqual(readFileSync(file),webp);
  assert.equal((await fetch(url+'?w=480')).status,404);
  publish(dir,packet,true);
  const small=await fetch(url+'?w=480');
  assert.equal(small.headers.get('content-type'),'image/webp');
  assert.deepEqual(Buffer.from(await small.arrayBuffer()),webp);
  writeFileSync(file,webp.subarray(0,24));
  for(const w of [480,800,1234])
    assert.deepEqual(Buffer.from(await (await fetch(url+'?w='+w)).arrayBuffer()),bytes);
  writeFileSync(file,webp);
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()),bytes);
  assert.ok((await (await fetch(base+'/'+id+'.html')).text()).includes("img-src 'self'"));
  db.review('submissions',id,{action:'hide'});
  assert.equal((await fetch(url+'?w=480')).status,404);
  assert.equal((await fetch(url)).status,404);
  assert.throws(()=>publish(dir,packet,true));
});
