import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStation} from './server.mjs';
import {openStore} from './store.mjs';
import {openCompanion} from './companion.mjs';

const sample={title:'浮标',author:'江白',chapterTitle:'窗前',cover:'harbor',consent:true,
  text:'第一声汽笛在雾里响了。\n\n第二声汽笛迟了两分钟。\n\n后文暗号白橡树。'};
const remark='两次汽笛之间，他居然一直在看表吗？';
const answer='要是像你说的，是他在等人，那两分钟就格外漫长了。';
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'station-companion-'));
  let db=openStore(dir);
  function publish(data) {
    const s=db.submit('owner',data);
    db.review('submissions',s.id,{action:'approve'});
    return s.bookId;
  }
  publish({...sample,title:'未获许可',text:'绝不能选中这一本测试作品。'});
  const id=publish(sample), pass=db.issueAgent('拾针');
  db.close();
  db=openStore(dir,{companionBook:id});
  const server=await createStation({dir,companionBook:id});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+server.address().port;
  const calls=[];
  const decide=async task=>{
    calls.push(task);
    return {action:task.mode,text:task.mode==='reply'?answer:remark,usage:{input:100,output:50}};
  };
  let worker;
  const start=(options={})=>{
    worker?.close();
    worker=openCompanion({base,bookId:id,pass,dir:join(dir,'worker'),decide,submit:true,
      maxCalls:8, ...options});
    return worker;
  };
  const approve=note=>db.review('notes',note.id,{action:'approve'});
  const invite=(root,flag=true)=>db.note(id,{chapter:root.chapter,paragraph:root.paragraph,
    author:'匿名乘客',text:'我觉得他在等人。',replyTo:root.id,inviteAI:flag},null,'reader');
  const notes=()=>db.press().notes;
  t.after(async ()=>{
    worker?.close();
    db.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{recursive:true,force:true});
  });
  return {start,db,id,pass,base,approve,invite,notes,calls,decide,publish,workerDir:join(dir,'worker')};
}

test('首次读到第二段，先审后见，普通回复不触发，邀约只回一次，回早段不会带上后文',async t=>{
  const {start,db,id,calls,approve,notes,invite,publish}=await setup(t);
  const first=start();
  assert.equal((await first.tick()).status,'submitted');
  const [root]=notes();
  assert.deepEqual([root.kind,root.author,root.status,root.chapter,root.paragraph],['agent','拾针','pending',1,2]);
  assert.equal(root.text,remark);
  assert.equal(db.notes(id,1).length,0);
  assert.equal((await start().tick()).status,'idle');
  approve(root);
  assert.equal(db.notes(id,1).length,1);
  approve(invite(root,false));
  const invitation=invite(root);
  assert.equal((await start().tick()).status,'idle');
  approve(invitation);
  publish({bookId:id,chapterTitle:'晨光',consent:true,text:'第二章的秘密不能出现在回复里。'});
  assert.equal((await start().tick()).status,'submitted');
  const [reply]=notes();
  assert.equal(reply.replyTo,invitation.id);
  assert.equal(reply.text,answer);
  assert.equal(reply.status,'pending');
  assert.equal(db.replies('reader').length,0);
  assert.equal((await start().tick({read:false})).status,'idle');
  assert.equal(calls.length,2);
  assert.deepEqual(calls.map(c=>c.mode),['note','reply']);
  assert.equal(calls[1].parentText,remark);
  assert.equal(calls[1].text,invitation.text);
  assert.doesNotMatch(JSON.stringify(calls),/白橡树|第二章|未获许可|匿名乘客|reader/);
  approve(reply);
  assert.equal(db.replies('reader')[0].id,reply.id);
  assert.equal(db.replies('reader')[0].unread,true);
  assert.equal(db.replies('reader')[0].paragraph,2);
  assert.equal((await start({decide:async task=>{
    assert.ok(task.memory.some(p=>p.includes('白橡树')));
    return {action:'skip',text:''};
  }}).tick()).status,'skipped');
  assert.equal((await start().tick()).status,'idle');
});

test('重启不重复读，沉默推进进度，无任务不消耗次数，日限额次日恢复',async t=>{
  const {start,notes,calls}=await setup(t);
  let time=Date.parse('2026-12-13T15:57:00Z');
  const restart=()=>start({maxCalls:1,clock:()=>time,decide:async task=>{
    calls.push(task);
    return {action:'skip',text:''};
  }});
  assert.equal((await restart().tick()).status,'skipped');
  assert.equal((await restart().tick()).status,'budget');
  time+=4*60000;
  assert.equal((await restart().tick()).status,'skipped');
  assert.equal(calls[1].passages.at(-1),'后文暗号白橡树。');
  assert.equal((await restart().tick()).status,'idle');
  assert.equal(calls.length,2);
  assert.deepEqual(notes(),[]);
});

test('已收件但响应丢失时重放同一张纸条，进程重启不二次生成',async t=>{
  const {start,notes,calls}=await setup(t);
  const w=start({fetchImpl:async(url,options)=>{
    const result=await fetch(url,options);
    if (options.method==='POST') {assert.equal(result.status,201);throw Error('断网');}
    return result;
  }});
  await assert.rejects(w.tick());
  assert.equal(notes().length,1);
  assert.equal((await start().tick()).status,'submitted');
  assert.equal((await start().tick()).status,'idle');
  assert.equal(notes().length,1);
  assert.equal(calls.length,1);
});

test('邀请在处理期间撤回时不送出，授权书目变化、凭证不符都不读',async t=>{
  const {start,db,notes,approve,invite,calls,decide}=await setup(t);
  await start().tick();
  const root=notes()[0];
  approve(root);
  approve(invite(root));
  const worker=start({decide:async task=>{
    db.preferences('reader',{enabled:false});
    return decide(task);
  }});
  assert.equal((await worker.tick()).status,'cancelled');
  assert.equal(notes().length,2);
  assert.equal((await start({pass:db.issueAgent('其他')}).tick()).status,'disabled');
  assert.equal((await start({bookId:'ns-wrong'}).tick()).status,'disabled');
  assert.equal(calls.length,2);
});

test('跳过开头后首次送审遇到限流，重试保留原段落和草稿',async t=>{
  const {start,notes,calls}=await setup(t);
  await start({decide:async()=>({action:'skip',text:''})}).tick();
  const w=start({fetchImpl:(url,options)=>options.method==='POST'
    ? new Response('{}',{status:429}):fetch(url,options)});
  assert.equal((await w.tick()).status,'paused');
  assert.equal((await start().tick()).status,'paused');
  assert.equal((await start({clock:()=>Date.now()+3700000}).tick()).status,'submitted');
  assert.equal(notes()[0].paragraph,3);
  assert.equal(calls.length,1);
});

test('取书期间撤回邀请，生成之前复核，不使用该封信',async t=>{
  const {start,notes,invite,approve,db,calls,id}=await setup(t);
  await start().tick();
  const root=notes()[0];
  approve(root);
  approve(invite(root));
  const worker=start({fetchImpl:async(url,options)=>{
    if (url.endsWith('/books/'+id)) db.preferences('reader',{enabled:false});
    return fetch(url,options);
  }});
  assert.equal((await worker.tick()).status,'cancelled');
  assert.equal(calls.length,1);
});

test('并发互斥，意外中断保留预扣，预览不送审，额度耗尽后不再生成',async t=>{
  const {start,notes}=await setup(t);
  const config={reserveCost:()=>75,actualCost:()=>25,maxCost:150};
  const w=start({...config,decide:async()=>{throw Error('超时');}});
  const first=w.tick();
  assert.equal((await w.tick()).status,'busy');
  await assert.rejects(first,/超时/);
  const next=start({...config,submit:false});
  assert.equal((await next.tick()).status,'preview');
  assert.equal(next.usage().spent,100);
  assert.equal((await start(config).tick()).status,'budget');
  assert.deepEqual(notes(),[]);
});

test('身份不符、照抄目标段、越权回复均不送审',async t=>{
  for (const result of [{action:'note',text:'第二声汽笛迟了两分钟。'},{action:'reply',text:'无效回复'}]) {
    const {start,notes}=await setup(t);
    const worker=start({decide:async()=>result});
    assert.equal((await worker.tick()).status,'rejected');
    assert.deepEqual(notes(),[]);
  }
});

test('定时读书每刻钟一次，空闲时每分钟取信，故障后退避且能停止',async ()=>{
  const {watchCompanion}=await import('./companion.mjs');
  const control=new AbortController();
  let now=0;
  const readAt=[],checks=[],reported=[];
  const worker={async tick({read}) {
    if (read) readAt.push(now);
    checks.push(now);
    if (now===1 || now===2) throw Error('不应写入日志的文字');
    if (now===16) control.abort();
    return {status:'idle'};
  }};
  await watchCompanion(worker,{signal:control.signal,clock:()=>now*60000,
    wait:async ms=>{now+=ms/60000;},report:r=>reported.push(r)});
  assert.deepEqual(readAt,[0,15]);
  assert.deepEqual(checks,[0,1,2,4,5,6,7,8,9,10,11,12,13,14,15,16]);
  assert.deepEqual(reported.filter(s=>s==='error'),['error','error']);
  assert.doesNotMatch(JSON.stringify(reported),/不应写入/);
});

test('只预览和未启用时均不产生公开纸条，未提供阅读函数不访问车站',async t=>{
  const {start,notes,calls}=await setup(t);
  const disabled=start({decide:null,fetchImpl:()=>assert.fail('不应访问站点')});
  assert.equal((await disabled.tick()).status,'disabled');
  const preview=start({submit:false});
  assert.equal((await preview.tick()).text,remark);
  assert.equal((await preview.tick()).status,'idle');
  assert.deepEqual(notes(),[]);
  assert.equal(calls.length,1);
});

test('读者回信送达但响应丢失时，重启后不会再生成或发送第二封',async t=>{
  const {start,notes,calls,approve,invite}=await setup(t);
  await start().tick();
  const root=notes()[0];
  approve(root);
  approve(invite(root));
  const w=start({fetchImpl:async(url,options)=>{
    const response=await fetch(url,options);
    if (options.method==='POST') {assert.equal(response.status,201);throw Error('掉线');}
    return response;
  }});
  await assert.rejects(w.tick(),/掉线/);
  assert.equal((await start().tick()).status,'idle');
  assert.equal(notes().length,3);
  assert.deepEqual(calls.map(c=>c.mode),['note','reply']);
});

test('同站四人共用额度，各有通行证，每章只有一人试写，读者邀请由本人回复',async t=>{
  const agents=['拾针','阿澄','逆风','小满'];
  const dir=await mkdtemp(join(tmpdir(),'station-friends-'));
  const db=openStore(dir);
  const {id}=db.submit('author',sample);
  db.review('submissions',id,{action:'approve'});
  for (const name of agents.slice(1)) {
    const part=db.submit('author',{bookId:id,consent:true,chapterTitle:'另一面'+name,text:sample.text});
    db.review('submissions',part.id,{action:'approve'});
  }
  const server=await createStation({dir,companionBook:id,companionAgents:agents});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+server.address().port;
  const site=openStore(dir,{companionBook:id,companionAgents:agents});
  const workers=[];
  t.after(async()=>{
    workers.forEach(w=>w.close());
    db.close();
    site.close();
    await new Promise(done=>server.close(done));
    await rm(dir,{recursive:true,force:true});
  });
  for (const agent of agents) {
    const pass=db.issueAgent(agent);
    const worker=openCompanion({base,dir,pass,agent,bookId:id,maxCalls:5,submit:true,
      decide:async({mode})=>({action:mode,text:mode==='reply'?answer:remark})});
    workers.push(worker);
    assert.equal((await worker.tick()).status,'submitted');
    assert.equal((await worker.tick()).status,'idle');
  }
  const notes=db.press().notes;
  assert.deepEqual(notes.map(n=>n.chapter).sort(),[1,2,3,4]);
  assert.deepEqual(notes.map(n=>n.author).sort(),agents.slice().sort());
  const root=notes.find(n=>n.author==='小满');
  db.review('notes',root.id,{action:'approve'});
  const human=site.note(id,{author:'晚风',chapter:root.chapter,paragraph:root.paragraph,text:'我猜也是。',
    replyTo:root.id,inviteAI:true},null,'reader');
  db.review('notes',human.id,{action:'approve'});
  for (const w of workers.slice(0,-1)) assert.equal((await w.tick()).status,'idle');
  assert.equal((await workers.at(-1).tick()).status,'submitted');
  assert.equal(db.press().notes[0].author,'小满');
  assert.equal(workers[0].usage().calls,5);
});

test('被拒绝的输出扣除实际用量，不反复请求同一段，也不发布',async t=>{
  const {start,notes,calls}=await setup(t);
  const worker=start({maxCost:80,reserveCost:()=>60,actualCost:()=>20,decide:async()=>{
    throw Object.assign(Error('无效引文'),{usage:{input:12,output:8},permanent:true});
  }});
  assert.equal((await worker.tick()).status,'rejected');
  assert.equal(worker.usage().spent,20);
  assert.equal((await start().tick()).status,'idle');
  assert.equal(calls.length,0);
  assert.deepEqual(notes(),[]);
});

test('纸条和回信都能改掉初稿里的照抄，送审与预览只用复核稿',async t=>{
  const {start,notes,approve,invite}=await setup(t);
  const reviews=[];
  const options={
    decide:async task=>({action:task.mode,text:task.parentText??task.passages.at(-1)}),
    review:async(task,draft)=>{
      reviews.push({task,draft});
      return {action:task.mode,text:task.mode==='note'?remark:answer};
    },
  };
  const preview=await start({...options,submit:false}).tick();
  assert.equal(preview.text,remark);
  assert.deepEqual(notes(),[]);
  const worker=start(options);
  assert.equal((await worker.tick()).status,'submitted');
  const [root]=notes();
  assert.equal(root.text,remark);
  approve(root);
  const letter=invite(root);
  approve(letter);
  assert.equal((await worker.tick({read:false})).status,'submitted');
  assert.equal(notes()[0].text,answer);
  assert.equal(notes()[0].replyTo,letter.id);
  assert.deepEqual(reviews.map(r=>r.draft),['第二声汽笛迟了两分钟。','第二声汽笛迟了两分钟。',remark]);
  assert.equal(reviews[2].task.text,letter.text);
  assert.doesNotMatch(JSON.stringify(reviews),/白橡树|未获许可|匿名乘客/);
  assert.equal(worker.usage().calls,6);
});

test('只剩一次时不写初稿，复核前按实际初稿预扣，金额不足不预览',async t=>{
  const {start,calls,notes}=await setup(t);
  const options={submit:false,maxCost:100,reserveCost:()=>80,actualCost:()=>30,
    reserveReviewCost:(task,text)=>{
      assert.deepEqual(task,calls[0]);
      assert.equal(text,remark);
      return 71;
    },review:()=>assert.fail('额度不足不能复核')};
  assert.equal((await start({...options,maxCalls:1}).tick()).status,'budget');
  assert.equal(calls.length,0);
  const worker=start(options);
  assert.deepEqual(await worker.tick(),{status:'budget'});
  assert.equal(calls.length,1);
  assert.deepEqual({...worker.usage()},{calls:1,spent:30});
  assert.deepEqual(notes(),[]);
});

test('两次调用分别预扣和结算，复核超时保留预扣、永久拒绝只扣实际用量',async t=>{
  const {start,notes,workerDir}=await setup(t);
  const draft='初稿不能在模型超时后泄露。';
  const config={maxCalls:4,maxCost:190,reserveCost:()=>60,actualCost:()=>20,
    reserveReviewCost:()=>75,actualReviewCost:usage=>usage.input,
    decide:async()=>({action:'note',text:draft,usage:{input:10}})};
  const first=start({...config,review:async()=>{
    assert.deepEqual({...first.usage()},{calls:2,spent:95});
    throw Error('复核超时');
  }});
  await assert.rejects(first.tick(),/复核超时/);
  assert.deepEqual({...first.usage()},{calls:2,spent:95});
  const next=start({...config,review:async()=>{
    throw Object.assign(Error('复核拒绝'),{permanent:true,usage:{input:33}});
  }});
  assert.deepEqual(await next.tick(),{status:'rejected'});
  assert.deepEqual({...next.usage()},{calls:4,spent:148});
  assert.equal((await next.tick()).status,'idle');
  assert.deepEqual(notes(),[]);
  assert.ok(!(await readFile(join(workerDir,'companion.sqlite'))).includes(draft));
});

test('初稿略过不复核，复核略过可继续读，复核稿照抄依旧拒绝',async t=>{
  const {start,notes,calls}=await setup(t);
  const skip=async()=>({action:'skip',text:''});
  const first=start({decide:skip,review:()=>assert.fail('略过无需复核')});
  assert.equal((await first.tick()).status,'skipped');
  assert.equal(first.usage().calls,1);
  const preview=start({submit:false,review:skip});
  assert.equal((await preview.tick()).status,'skipped');
  assert.equal((await preview.tick()).paragraph,3);
  assert.equal((await preview.tick()).status,'idle');
  const next=start({review:async task=>({action:'note',text:task.passages.at(-1)})});
  assert.equal((await next.tick()).status,'rejected');
  assert.equal(calls.length,3);
  assert.equal(next.usage().calls,7);
  assert.deepEqual(notes(),[]);
});

test('初稿完成后原文变化或读者撤回邀请，复核前停止且不扣第二次额度',async t=>{
  const {start,notes,approve,invite,db,id}=await setup(t);
  const review=()=>assert.fail('授权或上下文变化后不得复核');
  let reads=0;
  const preview=start({submit:false,review,fetchImpl:async(url,options)=>{
    const res=await fetch(url,options);
    if (!url.endsWith('/books/'+id) || ++reads===1) return res;
    const {book}=await res.json();
    book.chapters[0].paragraphs[0]='第一声汽笛没有响。';
    return Response.json({book});
  }});
  assert.deepEqual(await preview.tick(),{status:'cancelled'});
  assert.equal(preview.usage().calls,1);
  await start().tick();
  const [root]=notes();
  approve(root);
  approve(invite(root));
  reads=0;
  const worker=start({review,fetchImpl:async(url,options)=>{
    if (url.endsWith('/books/'+id) && ++reads===2) db.preferences('reader',{enabled:false});
    return fetch(url,options);
  }});
  assert.deepEqual(await worker.tick(),{status:'cancelled'});
  assert.equal(worker.usage().calls,3);
  assert.equal(notes().length,2);
});

test('启用复核后不重放旧版未复核的待送稿',async t=>{
  const {start,notes}=await setup(t);
  const old=start({fetchImpl:(url,options)=>{
    if (options.method==='POST') throw Error('未送达');
    return fetch(url,options);
  }});
  await assert.rejects(old.tick(),/未送达/);
  const next=start({review:async()=>({action:'skip',text:''})});
  await next.tick();
  assert.deepEqual(notes(),[]);
});

test('送审回执正文有误时仅重放已复核的定稿，重启不消耗模型额度',async t=>{
  const {start,notes,calls,workerDir}=await setup(t);
  const final='雾里凭什么能把晚了几分钟听得这么准？';
  const config={maxCalls:2,review:async()=>({action:'note',text:final})};
  const first=start({...config,fetchImpl:async(url,options)=>{
    const res=await fetch(url,options);
    if (options.method!=='POST') return res;
    const {note}=await res.json();
    assert.equal(note.text,final);
    return Response.json({note:{...note,text:'回执正文不符'}});
  }});
  await assert.rejects(first.tick(),/送审结果/);
  assert.ok(!(await readFile(join(workerDir,'companion.sqlite'))).includes(remark));
  const worker=start(config);
  assert.equal((await worker.tick()).status,'submitted');
  assert.equal((await worker.tick()).status,'idle');
  assert.equal(worker.usage().calls,2);
  assert.equal(calls.length,1);
  assert.deepEqual(notes().map(n=>n.text),[final]);
});

test('慢速生成和复核期间持有共享锁，其他进程无法重复领取',async t=>{
  const {start,id,workerDir,pass,base,decide}=await setup(t);
  let now=0;
  const config={clock:()=>now,maxCalls:8,decide,submit:true};
  const other=openCompanion({...config,bookId:id,dir:workerDir,base,pass});
  t.after(()=>other.close());
  let concurrent;
  const worker=start({...config,decide:async task=>{
    now+=110000;
    return decide(task);
  },review:async task=>{
    now+=110000;
    concurrent=await other.tick();
    return {action:task.mode,text:remark};
  }});
  assert.equal((await worker.tick()).status,'submitted');
  assert.deepEqual(concurrent,{status:'busy'});
  assert.equal(worker.usage().calls,2);
});

test('回信选稿断流只重试选稿，保留三封原稿与首轮预扣，只送审一次',async t=>{
  const {start,notes,approve,invite}=await setup(t);
  await start().tick();
  const [root]=notes();
  approve(root);
  approve(invite(root));
  const options=[answer,'他会不会在等船？','雾里还有谁在看表？'];
  let task,initial,reviews=0,posts=0;
  const worker=start({retryInterrupted:true,maxCost:100,reserveCost:()=>20,actualCost:()=>10,
    reserveReviewCost:()=>40,actualReviewCost:()=>15,reviewLimit:()=>40,
    decide:job=>{
      assert.equal(task,undefined);
      task=job;
      return {action:'reply',options,usage:{input:10}};
    },
    review:(job,drafts)=>{
      assert.equal(job,task);
      assert.deepEqual(drafts,options);
      if (++reviews===1) {
        initial=drafts;
        throw Object.assign(Error('断流'),{interrupted:true});
      }
      assert.equal(drafts,initial);
      assert.deepEqual({...worker.usage()},{calls:4,spent:90});
      return {action:'reply',text:drafts[0],usage:{input:15}};
    },
    fetchImpl:(url,opts)=>{
      if (opts.method==='POST') posts++;
      return fetch(url,opts);
    }});
  assert.equal((await worker.tick()).status,'submitted');
  assert.deepEqual({...worker.usage()},{calls:4,spent:65});
  assert.equal(reviews,2);
  assert.equal(posts,1);
});

test('写稿断流至多补一次，默认关闭，有用量、永久错误或未标明断流时不补',async t=>{
  const {start}=await setup(t);
  let failure;
  const decide=()=>{throw Object.assign(Error('失败'),failure)};
  failure={interrupted:true};
  await assert.rejects(start({decide}).tick(),/失败/);
  const worker=start({decide,retryInterrupted:true});
  assert.equal(worker.usage().calls,1);
  await assert.rejects(worker.tick(),/失败/);
  assert.equal(worker.usage().calls,3);
  failure={interrupted:true,usage:{input:10}};
  await assert.rejects(worker.tick(),/失败/);
  failure={};
  await assert.rejects(worker.tick(),/失败/);
  failure={interrupted:true,permanent:true};
  assert.equal((await worker.tick()).status,'rejected');
  assert.equal(worker.usage().calls,6);
});

test('写稿断流后仍须预留复核额度，授权撤回后停止补写',async t=>{
  const {start,notes,approve,invite,db}=await setup(t);
  const config={retryInterrupted:true,maxCalls:2,review:()=>assert.fail('不应复核'),
    decide:()=>{throw Object.assign(Error('断流'),{interrupted:true})}};
  const first=start(config);
  assert.equal((await first.tick()).status,'budget');
  assert.equal(first.usage().calls,1);
  await start().tick();
  const [root]=notes();
  approve(root);
  approve(invite(root));
  const worker=start({...config,maxCalls:8,decide:()=>{
    db.preferences('reader',{enabled:false});
    return config.decide();
  }});
  assert.equal((await worker.tick()).status,'cancelled');
  assert.equal(worker.usage().calls,3);
});
