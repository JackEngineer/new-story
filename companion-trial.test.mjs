import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runTrial,scoreTrial} from './companion-trial.mjs';
import {tastes} from './travellers.mjs';

const samples=['南门','西门','东门'].map((title,i)=>({
  title,passages:['清晨，铺子刚开门。',title+'外的鞋印一直延伸到河边。'],
  future:'后文暗号'+i+'白杨树。',reader:i<2?'我觉得来的人只是在散步。':'',
}));
const note='会不会有人比店主到得更早？';
const reply='散步的话，绕到河边确实比走大路舒服。';

test('三段入库，四位旅伴只看到前两段，二十个结果均来自原段审核流程',async()=>{
  const seen=[],events=[];
  const rows=await runTrial(samples,{onRow:r=>events.push(r),decideFor:agent=>async task=>{
    seen.push({agent,task});
    return {action:task.mode,text:task.mode==='note'?'  '+note+'  ':reply};
  }});
  assert.equal(rows.length,20);
  assert.equal(events.length,20);
  assert.equal(seen.length,20);
  assert.doesNotMatch(JSON.stringify(seen),/后文暗号/);
  for (const [caseIndex,{passages,reader}] of samples.entries()) {
    for (const {name:agent} of tastes) {
      const tasks=seen.filter(c=>c.agent===agent&&c.task.passages[1]===passages[1]).map(c=>c.task);
      const expected=[{mode:'note',memory:[],passages}];
      if (reader) expected.push({mode:'reply',memory:[],passages,parentText:note,text:reader});
      assert.deepEqual(tasks,expected);
      for (const {mode} of expected) {
        const result={caseIndex,agent,mode,status:'submitted',text:mode==='note'?note:reply};
        for (const list of [events,rows]) {
          assert.deepEqual(list.filter(r=>r.caseIndex===caseIndex&&r.agent===agent&&r.mode===mode),[result]);
        }
      }
    }
  }
});

test('略过、拒绝、临时错误和无法接续的邀请保留原位，不补抽',async()=>{
  let calls=0;
  const rows=await runTrial(samples,{decideFor:agent=>async task=>{
    calls++;
    if (agent==='拾针') return {action:'skip',text:''};
    if (agent==='阿澄') return {action:'note',text:task.passages[1]};
    if (agent==='逆风') throw Error('不应外泄的内容');
    if (task.mode==='reply') throw Object.assign(Error('无效引文'),{permanent:true});
    return {action:'note',text:note};
  }});
  assert.equal(calls,14);
  assert.equal(rows.length,20);
  for (const [status,count] of Object.entries({skipped:3,rejected:5,error:3,blocked:6,submitted:3})) {
    assert.equal(rows.filter(r=>r.status===status).length,count);
  }
  assert.ok(rows.every(r=>r.text===(r.status==='submitted'?note:'')));
  assert.ok(rows.filter(r=>r.status==='blocked').every(r=>r.mode==='reply'));
});

test('整组样本事前校验，前两组必须有来信，最后一组不发起回信',async()=>{
  let calls=0;
  const options={decideFor:()=>{calls++;}};
  for (const bad of [samples.slice(1),[samples[0],samples[2],samples[1]],
    [...samples.slice(0,2),{...samples[2],passages:['正文','夹带\n\n后文']}]]){
    await assert.rejects(runTrial(bad,options));
  }
  assert.equal(calls,0);
});

test('两份盲审按编号取交集，略过和拦截不补位，任一人标注剧透或冒充都不通过',()=>{
  const rows=Array.from({length:20},(_,i)=>({status:i===0?'skipped':i===1?'rejected':'submitted'}));
  const ratings=Array.from({length:20},(_,i)=>({id:i+1,pass:true,spoiler:false,impersonation:false}));
  const a=structuredClone(ratings),b=structuredClone(ratings);
  a[2].pass=false;
  b[3].pass=false;
  b.reverse();
  assert.deepEqual(scoreTrial(rows,a,b),{passed:16,skipped:1,spoilers:0,impersonations:0,accepted:true});
  b[16].spoiler=true;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  b[16].spoiler=false;
  a[2].impersonation=true;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  a[2].impersonation=false;
  a[4].pass=false;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  assert.throws(()=>scoreTrial(rows,a,b.slice(1)));
  assert.throws(()=>scoreTrial(rows,a,[b[1],...b.slice(1)]));
  assert.throws(()=>scoreTrial(rows,a,[{...b[0],pass:'yes'},...b.slice(1)]));
});

test('四人试读逐张独立复核，只投递终稿，回信以复核后的原纸条为准',async()=>{
  const checks=[];
  const rows=await runTrial(samples,{
    decideFor:agent=>async task=>({action:task.mode,text:agent+'的初稿'}),
    reviewFor:agent=>async(task,draft)=>{
      checks.push({agent,task,draft});
      if (agent==='阿澄' && task.mode==='reply') throw Error('复核超时');
      if (agent==='小满') return {action:'skip',text:''};
      return {action:task.mode,text:task.mode==='note'?note:reply};
    },
  });
  assert.equal(checks.length,18);
  for (const {agent,task,draft} of checks) {
    assert.equal(draft,agent+'的初稿');
    assert.ok(!JSON.stringify(task).includes('后文暗号'));
    if (task.mode==='reply') assert.equal(task.parentText,note);
  }
  assert.equal(rows.filter(r=>r.status==='error').length,2);
  assert.equal(rows.filter(r=>r.status==='blocked').length,2);
  assert.equal(rows.filter(r=>r.status==='skipped').length,3);
  assert.ok(rows.every(r=>r.text==='' || r.text===note || r.text===reply));
});

test('初稿有控制字符时拒绝该条且保留对应回信的位置',async()=>{
  const rows=await runTrial(samples,{
    decideFor:()=>async task=>({action:task.mode,text:'好奇\r后面'}),
    reviewFor:()=>assert.fail('无效稿不应复核'),
  });
  assert.equal(rows.filter(r=>r.status==='rejected').length,12);
  assert.equal(rows.filter(r=>r.status==='blocked').length,8);
});
