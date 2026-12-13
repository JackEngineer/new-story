import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runTrial} from './companion-trial.mjs';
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
