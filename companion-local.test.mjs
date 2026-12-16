import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createStation} from './server.mjs';
import {openPrivate,openStore} from './store.mjs';
import {openLocalReading} from './companion-local.mjs';

const sample={title:'等渡船',passages:['老人把钟拨快了一刻。','他把船票压在钟下。'],future:'后来他把船卖了。',
  notes:{阿澄:'他怕有人等急了吧。',拾针:'那一刻钟，跟发船的时间一样长吗？'}};
const keep={verdict:'keep',anchor:1,readerCue:1,reason:'回应了来信。'};
const answer=i=>({action:'reply',text:'把时间藏在票下面，是不是怕盯着看更慢？第'+i+'回。'});
function model(value) {
  return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:10},
    output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
}

async function reader({base,bookId}) {
  const page=await fetch(base+'/'+bookId+'.html');
  const cookie=page.headers.get('set-cookie').split(';')[0];
  const html=await page.text();
  async function request(path,data,status=200) {
    const response=await fetch(base+'/api/'+path,{headers:{cookie,origin:base,'Content-Type':'application/json'},
      method:data?'POST':'GET',body:data?JSON.stringify(data):undefined});
    assert.equal(response.status,status,path);
    return response.json();
  }
  const ticket=(await request('ticket')).id;
  const local=html.includes('"localReading":true');
  const notes='books/'+bookId+'/notes';
  const poll=(id,status)=>request('local-replies/'+id,null,status);
  async function pageData(path,id) {
    const body=await (await fetch(base+path,{headers:{cookie}})).text();
    return JSON.parse(body.split('id="'+id+'">')[1].split('</script>')[0]);
  }
  return {html,request,poll,ticket,
    counts:async()=>(await pageData('/'+bookId+'.html','book-data')).noteCounts,
    unread:async()=>(await pageData('/','catalog')).community.unread,
    async send(replyTo,text,inviteAI=true,status=201) {
      const {note}=await request(notes,{ticket,replyTo,text,author:'测试读者',chapter:1,paragraph:2,inviteAI},status);
      if (status===201) assert.equal(note.status,inviteAI && local?'published':'pending');
      return note?.id;
    },
    notes:async()=>(await request(notes+'?chapter=1')).notes,
    enabled:enabled=>request('travellers',{ticket,enabled}),
    async result(id) {
      for (let index=0;index<200;index++) {
        const result=await poll(id);
        if (result.status!=='waiting') return result;
        await wait(10);
      }
      assert.fail('回信没有结束');
    },
  };
}

async function fixture(t,options={}) {
  const dir=await mkdtemp(join(tmpdir(),'reading-'));
  let station;
  t.after(async()=>{
    await station?.close();
    await rm(dir,{recursive:true,force:true});
  });
  const calls=[];
  const config={dir,sample,apiKey:'offline',maxCalls:40,maxCost:1000000,
    modelFetch:async(_,req)=>{
      const body=JSON.parse(req.body);
      const input=JSON.parse(body.input);
      calls.push({...body,input});
      return model(input.待复核初稿 ? keep : answer(calls.length));
    },...options};
  station=await openLocalReading(config);
  const client=await reader(station);
  return {station,client,calls,config};
}

test('两位旅伴接续回同一段，写稿和复核只拿本次来信、上封纸条和已读两段',async t=>{
  const {station,client,calls}=await fixture(t);
  assert.match(client.html,/"localReading":true/);
  assert.match(station.base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const [cheng,zhen]=station.notes;
  assert.deepEqual(station.notes.map(n=>n.author),['阿澄','拾针']);
  const reader2=await reader(station);
  const first=await client.send(cheng.id,'我担心他错过船。');
  const other=await reader2.send(zhen.id,'我担心船会晚点。');
  await reader2.poll(first,404);
  for (const [id,r] of [[first,client],[other,reader2]]) {
    const result=await r.result(id);
    assert.equal(result.status,'ready');
    const [reply]=(await r.request('replies')).notes;
    assert.deepEqual([reply.id,reply.replyTo,reply.paragraph,reply.unread],[result.replyId,id,2,true]);
    assert.ok((await r.notes()).find(n=>n.id===reply.id)?.canInvite);
  }
  const previous=(await client.result(first)).replyId;
  await client.request('replies/read',{ticket:(await client.request('ticket')).id,id:previous});
  assert.equal((await client.request('replies')).notes[0].unread,false);
  const conversations=[
    ['阿澄',cheng.text,'我担心他错过船。'],
    ['拾针',zhen.text,'我担心船会晚点。'],
  ];
  let parent=previous;
  for (let i=0;i<8;i++) {
    const text='我担心的还有第'+i+'件事。';
    const source=(await client.notes()).find(n=>n.id===parent);
    conversations.push(['阿澄',source.text,text]);
    const result=await client.result(await client.send(parent,text));
    assert.equal(result.status,'ready');
    parent=result.replyId;
  }
  assert.equal(calls.length,20);
  assert.deepEqual({...station.usage()},{calls:20,spent:8000});
  for (const [i,{model,instructions,input}] of calls.entries()) {
    assert.equal(model,'gpt-5.4');
    const [agent,source,letter]=conversations[Math.floor(i/2)];
    assert.ok(instructions.includes(agent));
    assert.deepEqual(input.前文,[sample.passages[0]]);
    assert.equal(input.当前段落,sample.passages[1]);
    assert.equal(input.读者刚回给我的话,letter);
    assert.equal(input.我之前写的纸条,source);
    assert.equal(input.待复核初稿,i%2?answer(i).text:undefined);
    assert.doesNotMatch(JSON.stringify(input),/把船卖了|测试读者/);
  }
});

test('本机指南只介绍两位内置旅伴和主动邀请，不提供外部旅伴发帖说明',async t=>{
  const {station,calls}=await fixture(t);
  const guide=await (await fetch(station.base+'/agent.json')).json();
  assert.deepEqual(guide.travellers.map(t=>t.name),['阿澄','拾针']);
  const text=guide.instructions.join('');
  assert.match(text,/回复.*笔名.*勾选.*发送.*OpenAI/);
  assert.match(text,/开场纸条.*仅本车票可见/);
  assert.match(text,/普通留言.*待审/);
  assert.match(text,/不一定.*回信/);
  assert.doesNotMatch(JSON.stringify(guide),/通行证|Bearer|POST|taskKey|24 小时|每章|\/api\//);
  assert.equal(calls.length,0);
});

test('开场纸条共享，来信、续问、回信引用和读数只跟随自己的车票',async t=>{
  const {station,client,calls}=await fixture(t);
  const other=await reader(station);
  const opening=station.notes.map(n=>n.id).reverse();
  const first=await client.send(station.notes[0].id,'我担心他会忘了那张票。');
  const reply=(await client.result(first)).replyId;
  const next=await client.send(reply,'我还担心那张票藏得太好。');
  const last=(await client.result(next)).replyId;
  const ids=notes=>notes.map(n=>n.id);
  const trail='companions?name='+encodeURIComponent('阿澄');
  for (const [r,own] of [[client,true],[other,false]]) {
    const visible=own?[last,next,reply,first,...opening]:opening;
    assert.deepEqual(ids(await r.notes()),visible);
    assert.deepEqual(ids((await r.request('notes')).notes),visible);
    assert.deepEqual(ids((await r.request('notes/mine')).notes),own?[next,first]:[]);
    assert.deepEqual(ids((await r.request('replies')).notes),own?[last,reply]:[]);
    assert.deepEqual(await r.counts(),[{chapter:1,paragraph:2,total:visible.length}]);
    assert.equal(await r.unread(),own?2:0);
    const history=(await r.request(trail)).notes;
    assert.deepEqual(ids(history),own?[last,reply,station.notes[0].id]:[station.notes[0].id]);
    assert.equal(history[0].parentText,own?'我还担心那张票藏得太好。':null);
    const {travellers}=await r.request('travellers');
    assert.deepEqual(travellers.map(t=>t.name),['阿澄','拾针']);
    assert.equal(travellers[0].notes,history.length);
    assert.ok(travellers[0].recommendation.reason.includes('留下了 '+history.length+' 张'));
    assert.equal((await r.request('companions')).companions.find(c=>c.author==='阿澄').notes,history.length);
  }
  for (const path of ['notes','books/'+station.bookId+'/notes?chapter=1',trail]) {
    const {notes}=await (await fetch(station.base+'/api/'+path)).json();
    assert.deepEqual(ids(notes),path===trail?[station.notes[0].id]:opening);
  }
  await other.poll(first,404);
  await other.request('replies/read',{ticket:other.ticket,id:last},404);
  await other.request('travellers',{ticket:other.ticket,name:'小满',following:true},400);
  for (const id of [first,reply,next,last]) {
    await other.send(id,'另一张车票的普通留言',false,404);
    await other.send(id,'另一张车票的邀请',true,404);
  }
  assert.equal(await client.unread(),2);
  assert.equal(calls.length,4);
  await client.enabled(false);
  assert.deepEqual(await client.counts(),[]);
  assert.deepEqual((await client.request('notes')).notes,[]);
  await client.enabled(true);
  assert.deepEqual(ids(await client.notes()),[last,next,reply,first,...opening]);
  assert.deepEqual(ids(await other.notes()),opening);
});

test('普通留言待审，缺少车票、非旅伴原帖和无法摘词的邀请不触发模型',async t=>{
  const {station,client,calls}=await fixture(t);
  const [parent]=station.notes;
  const plain=await client.send(parent.id,'只想写在这里',false);
  await client.poll(plain,404);
  assert.ok(!(await client.notes()).some(n=>n.id===plain));
  assert.equal((await client.request('notes/mine')).notes[0].status,'pending');
  await client.request('books/'+station.bookId+'/notes',{inviteAI:true,replyTo:parent.id,
    chapter:1,paragraph:2,text:'忘记车票',author:'乘客'},409);
  const short=await client.send(parent.id,'嗯');
  assert.deepEqual(await client.result(short),{status:'skipped'});
  assert.deepEqual(await client.result(await client.send(parent.id,'？？')), {status:'skipped'});
  await client.send(short,'回给读者',true,403);
  assert.equal(calls.length,0);
  assert.equal(station.usage().calls,0);
});

test('同一旅伴写稿断流、复核拒绝、复核断流和重复稿均不重发，后续来信仍各自对应',async t=>{
  const seen=[];
  const fail=()=>{ throw Object.assign(Error('断流'),{code:'ECONNRESET'}); };
  const actions=[fail,answer(2),{...keep,anchor:0,readerCue:0,verdict:'skip'},answer(4),fail,
    answer(6),keep,answer(6),keep,answer(10),keep];
  const {station,client}=await fixture(t,{modelFetch:async(_,req)=>{
    const input=JSON.parse(JSON.parse(req.body).input);
    seen.push(input.读者刚回给我的话);
    const action=actions.shift();
    return action===fail?fail():model(action);
  }});
  const ids=[];
  for (let i=1;i<=6;i++) ids.push(await client.send(station.notes[0].id,'担心'+i));
  const results=await Promise.all(ids.map(id=>client.result(id)));
  assert.deepEqual(results.map(r=>r.status),['error','skipped','error','ready','error','ready']);
  assert.deepEqual(seen,[1,2,2,3,3,4,4,5,5,6,6].map(i=>'担心'+i));
  const replies=(await client.request('replies')).notes;
  assert.deepEqual(replies.map(n=>[n.replyTo,n.text]),[[ids[5],answer(10).text],[ids[3],answer(6).text]]);
  assert.ok(station.usage().spent>11*400);
  assert.equal(station.usage().calls,11);
});

test('重复稿被限流后立即关站，同一账本只记试读状态和用量，不留重试稿或改动其他站的稿件',async t=>{
  const actions=[answer(1),keep,answer(1),keep];
  const {station,client,config}=await fixture(t,{modelFetch:async()=>model(actions.shift())});
  const ledger=openPrivate(config.dir,'companion.sqlite');
  const other=JSON.stringify({scope:'ordinary',text:'另一座普通站的待审稿。'});
  try {
    ledger.prepare("INSERT INTO work VALUES ('other','pending',?,123)").run(other);
    const send=async text=>client.result(await client.send(station.notes[0].id,text));
    assert.equal((await send('我担心会迟到。')).status,'ready');
    assert.deepEqual(await send('我还担心船会晚点。'),{status:'error'});
    assert.equal(actions.length,0);
    await station.close();
    assert.deepEqual(await readdir(config.dir),['companion.sqlite']);
    assert.deepEqual(ledger.prepare("SELECT * FROM work WHERE draft IS NOT NULL OR state='pending'").all().map(r=>({...r})),
      [{key:'other',state:'pending',draft:other,retryAt:123}]);
    assert.ok(!(await readFile(join(config.dir,'companion.sqlite'))).includes(answer(1).text));
    const fresh=await openLocalReading(config);
    try { assert.deepEqual({...fresh.usage()},{calls:4,spent:1600}); }
    finally { await fresh.close(); }
  } finally { ledger.close(); }
});

test('写稿中关闭 AI 同时撤销正在处理和排队的邀请，重开后只接新信',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  const seen=[];
  const {station,client}=await fixture(t,{modelFetch:async(_,req)=>{
    seen.push(JSON.parse(JSON.parse(req.body).input).读者刚回给我的话);
    if (seen.length===1) {
      started.resolve();
      await release.promise;
    }
    return model(seen.length===3?keep:answer(seen.length));
  }});
  const [cheng,zhen]=station.notes;
  const stranger=await reader(station);
  let first,next,fresh;
  try {
    first=await client.send(cheng.id,'担心一');
    await started.promise;
    assert.deepEqual(await client.poll(first),{status:'waiting'});
    next=await client.send(zhen.id,'担心二');
    assert.deepEqual(await client.poll(next),{status:'waiting'});
    await client.enabled(false);
    for (const id of [first,next]) {
      assert.deepEqual(await client.poll(id),{status:'cancelled'});
      await stranger.poll(id,404);
    }
    await client.poll(cheng.id,404);
    await client.poll('unknown',404);
    assert.deepEqual(await client.notes(),[]);
    await client.send(cheng.id,'停用时再发',true,404);
    await client.enabled(true);
    for (const id of [first,next]) assert.deepEqual(await client.poll(id),{status:'cancelled'});
    fresh=await client.send(zhen.id,'担心三');
    assert.deepEqual(seen,['担心一']);
  } finally { release.resolve(); }
  assert.equal((await client.result(fresh)).status,'ready');
  assert.deepEqual(seen,['担心一','担心三','担心三']);
  assert.deepEqual((await client.request('replies')).notes.map(n=>n.replyTo),[fresh]);
  await client.enabled(false);
  for (const id of [first,next]) assert.deepEqual(await client.poll(id),{status:'cancelled'});
  await client.poll(fresh,404);
});

test('撤邀后遇断流，来信人只收到取消状态，队列仍能处理其他车票',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  let calls=0;
  const {station,client}=await fixture(t,{modelFetch:async()=>{
    if (++calls===1) {
      started.resolve();
      await release.promise;
      throw Error('断流');
    }
    return model(calls===2?answer(2):keep);
  }});
  const other=await reader(station);
  let first,next;
  try {
    first=await client.send(station.notes[0].id,'担心没赶上');
    await started.promise;
    next=await other.send(station.notes[0].id,'担心迟到了');
    await client.enabled(false);
    await client.poll(next,404);
  } finally { release.resolve(); }
  assert.equal((await other.result(next)).status,'ready');
  assert.deepEqual(await client.poll(first),{status:'cancelled'});
  await other.poll(first,404);
});

test('两人共用试读额度，重开站只沿用账本，不复用旧书或来信',async t=>{
  const {station,client,config,calls}=await fixture(t,{maxCalls:3});
  const old=await client.send(station.notes[0].id,'担心船期');
  assert.equal((await client.result(old)).status,'ready');
  assert.deepEqual(await client.result(await client.send(station.notes[1].id,'担心潮水')),{status:'budget'});
  await station.close();
  assert.deepEqual(await readdir(config.dir),['companion.sqlite']);
  const fresh=await openLocalReading(config);
  try {
    assert.notEqual(fresh.bookId,station.bookId);
    const next=await reader(fresh);
    await next.poll(old,404);
    assert.deepEqual(await next.result(await next.send(fresh.notes[0].id,'担心重启')),{status:'budget'});
    assert.deepEqual({...fresh.usage()},{calls:2,spent:800});
    assert.equal(calls.length,2);
  } finally { await fresh.close(); }
});

test('金额不足或可用次数为零时明确提示，写稿前不发请求',async t=>{
  for (const limits of [{maxCalls:0},{maxCost:1}]) {
    const {station,client,calls}=await fixture(t,limits);
    assert.deepEqual(await client.result(await client.send(station.notes[0].id,'担心票价')),{status:'budget'});
    assert.equal(calls.length,0);
    assert.deepEqual({...station.usage()},{calls:0,spent:0});
  }
});

test('拒绝旧站和公开或私人书架配置，普通站的邀请仍需人工审核且没有轮询入口',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'normal-'));
  const db=openStore(dir);
  const {id:bookId}=db.submit('author',{title:sample.title,author:'夜航',cover:'harbor',chapterTitle:'等船',
    consent:true,text:sample.passages.join('\n\n')});
  db.review('submissions',bookId,{action:'approve'});
  db.issueAgent('拾针');
  const note=db.note(bookId,{chapter:1,paragraph:2,text:sample.notes.拾针},'拾针');
  db.review('notes',note.id,{action:'approve'});
  const options={dir,companionBook:bookId};
  const server=await createStation(options);
  t.after(async()=>{
    await new Promise(done=>server.close(done));
    db.close();
    await rm(dir,{recursive:true,force:true});
  });
  await assert.rejects(openLocalReading({dir,sample,apiKey:'offline',modelFetch:assert.fail,maxCalls:10,maxCost:100000}));
  for (const config of [{origin:'https://example.com'},{shelf:'private'}]) {
    await assert.rejects(createStation({...options,...config,localReading:{}}),{status:400});
  }
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+server.address().port;
  const client=await reader({base,bookId});
  const guide=await (await fetch(base+'/agent.json')).json();
  assert.equal(guide.leaveNote.method,'POST');
  assert.equal(guide.tasks.authorization,'Bearer');
  assert.match(guide.instructions.join(''),/通行证.*24 小时内最多 8 张/);
  assert.doesNotMatch(client.html,/"localReading":true/);
  const id=await client.send(note.id,'担心渡船');
  await client.poll(id,404);
  assert.equal(db.press().notes.find(n=>n.id===id).status,'pending');
  assert.equal((await client.notes()).length,1);
  const editor=openStore(dir,options);
  try {
    editor.review('notes',id,{action:'approve'});
    const post={chapter:1,paragraph:2,text:answer(1).text,replyTo:id,taskKey:'a'.repeat(64)};
    editor.note(bookId,post,'拾针');
    const next=await client.send(note.id,'担心天气');
    editor.review('notes',next,{action:'approve'});
    assert.throws(()=>editor.note(bookId,{...post,replyTo:next,text:answer(2).text,taskKey:'b'.repeat(64)},'拾针'),{status:429});
  } finally { editor.close(); }
});
