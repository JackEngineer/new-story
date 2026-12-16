import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {openLocalReading} from './companion-local.mjs';

const sample={title:'等渡船',passages:['老人把钟拨快了一刻。','他把船票压在钟下。'],future:'后来他把船卖了。',
  notes:{阿澄:'他怕有人等急了吧。',拾针:'那一刻钟，跟发船的时间一样长吗？'}};
const keep={verdict:'keep',anchor:'船票',readerCue:'担心',reason:'回应了来信。'};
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
  const notes='books/'+bookId+'/notes';
  const poll=(id,status)=>request('local-replies/'+id,null,status);
  return {html,request,poll,
    async send(replyTo,text,inviteAI=true,status=201) {
      const {note}=await request(notes,{ticket,replyTo,text,author:'测试读者',chapter:1,paragraph:2,inviteAI},status);
      if (status===201) assert.equal(note.status,'pending');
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
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  const config={dir,sample,apiKey:'offline',maxCalls:40,maxCost:1000000,
    modelFetch:async(_,req)=>{
      const body=JSON.parse(req.body);
      const input=JSON.parse(body.input);
      calls.push({...body,input});
      return model(input.待复核初稿 ? keep : answer(calls.length));
    },...options};
  const station=await openLocalReading(config);
  t.after(()=>station.close());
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
  let parent=previous;
  for (let i=0;i<8;i++) {
    const result=await client.result(await client.send(parent,'我担心的还有第'+i+'件事。'));
    assert.equal(result.status,'ready');
    parent=result.replyId;
  }
  assert.equal(calls.length,20);
  assert.deepEqual({...station.usage()},{calls:20,spent:8000});
  for (const [i,{model,instructions,input}] of calls.entries()) {
    assert.equal(model,'gpt-5.4');
    assert.ok(instructions.includes(i===2 || i===3?'拾针':'阿澄'));
    assert.deepEqual(input.前文,[sample.passages[0]]);
    assert.equal(input.当前段落,sample.passages[1]);
    assert.equal(input.读者刚回给我的话,i<2?'我担心他错过船。':i<4?'我担心船会晚点。':'我担心的还有第'+(Math.floor(i/2)-2)+'件事。');
    assert.equal(input.我之前写的纸条,i<2?cheng.text:i<4?zhen.text:i<6?answer(1).text:answer(i-(i%2)-1).text);
    assert.equal(input.待复核初稿,i%2?answer(i).text:undefined);
    assert.doesNotMatch(JSON.stringify(input),/把船卖了|测试读者/);
  }
});
