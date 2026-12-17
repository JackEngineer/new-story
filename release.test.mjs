import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

test('仅使用公网清单就能开站、查看书库和阅读，排除本机同步与试读工具',async t=>{
  const files=(await readFile(new URL('./release-files.txt',import.meta.url),'utf8')).trim().split('\n');
  assert.deepEqual(files,[...new Set(files)].sort());
  const dir=await mkdtemp(join(tmpdir(),'new-story-release-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for(const file of files){
    assert.match(file,/^(?:[a-z]+\.(?:mjs|js|html|css)|logo\.svg)$/);
    assert.doesNotMatch(file,/^(?:companion|manuscript|verify)/);
    await copyFile(new URL(file,import.meta.url),join(dir,file));
  }
  const {createStation}=await import(pathToFileURL(join(dir,'server.mjs')));
  const {openStore}=await import(pathToFileURL(join(dir,'store.mjs')));
  const data=await mkdtemp(join(tmpdir(),'new-story-smoke-'));
  t.after(()=>rm(data,{recursive:true,force:true}));
  const db=openStore(data);
  let id;
  try {
    ({id}=db.submit('demo',{title:'夜航',author:'夏天',intro:'夏夜的海风',cover:'tide',
      chapterTitle:'回港',text:'远处的塔顶，有一颗明亮的星。',consent:true}));
    db.review('submissions',id,{action:'approve'});
  } finally { db.close(); }
  const server=await createStation({dir:data});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const get=path=>fetch('http://127.0.0.1:'+server.address().port+path);
    const home=await get('/');
    assert.equal(home.status,200);
    assert.match(await home.text(),/夜航/);
    const book=await get('/'+id+'.html');
    assert.equal(book.status,200);
    assert.match(await book.text(),/远处的塔顶/);
    assert.equal((await get('/api/press')).status,403);
  } finally {
    await new Promise(done=>{server.close(done);server.closeAllConnections();});
  }
});
