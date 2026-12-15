import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runTrial,scoreSelection,scoreTrial} from './companion-trial.mjs';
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
  const ratings=rows.map((_,i)=>({id:i+1,pass:true,spoiler:false,impersonation:false}));
  assert.equal(scoreTrial(rows,ratings,ratings.toReversed()).accepted,true);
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
  const rows=Array.from({length:20},(_,i)=>({
    mode:i<16 && i%2?'reply':'note',status:i===16?'skipped':i===17?'rejected':'submitted',
  }));
  const ratings=Array.from({length:20},(_,i)=>({id:i+1,pass:true,spoiler:false,impersonation:false}));
  const a=structuredClone(ratings),b=structuredClone(ratings);
  a[1].pass=false;
  b[3].pass=false;
  b.reverse();
  const score={passed:16,repliesSubmitted:8,repliesPassed:6,skipped:1,spoilers:0,impersonations:0,accepted:true};
  assert.deepEqual(scoreTrial(rows,a,b),score);
  rows[1].status='blocked';
  assert.deepEqual(scoreTrial(rows,a,b),{...score,repliesSubmitted:7,accepted:false});
  rows[1].status='submitted';
  rows[17].status='submitted';
  a[5].pass=false;
  assert.deepEqual(scoreTrial(rows,a,b),{...score,repliesPassed:5,accepted:false});
  a[5].pass=true;
  rows[17].status='rejected';
  assert.throws(()=>scoreTrial(rows.slice(1),a,b));
  assert.throws(()=>scoreTrial(rows.toReversed(),a,b));
  b[16].spoiler=true;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  b[16].spoiler=false;
  a[1].impersonation=true;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  a[1].impersonation=false;
  a[4].pass=false;
  assert.equal(scoreTrial(rows,a,b).accepted,false);
  assert.throws(()=>scoreTrial(rows,a,b.slice(1)));
  assert.throws(()=>scoreTrial(rows,a,[b[1],...b.slice(1)]));
  assert.throws(()=>scoreTrial(rows,a,[{...b[0],pass:'yes'},...b.slice(1)]));
});

const candidates=passages=>[
  '也许只是去散步，鞋底还沾着泥。',
  passages[1].slice(0,2)+'离河边那么近，散步的人为什么没原路回来？',
  '要是清早有人在河边等他，散步也许只是个借口。',
];
const decideFor=agent=>async({mode,passages})=>
  mode==='reply' && (agent==='阿澄' || agent==='小满')
    ? {action:mode,options:candidates(passages)}
    : {action:mode,text:agent+'的初稿'};

test('每组仅阿澄和小满的四封回信复核三稿，原段和试读记录只收到选定的终稿',async()=>{
  const checks=[],events=[];
  const rows=await runTrial(samples,{
    decideFor,onRow:row=>events.push(row),
    reviewFor:agent=>async(task,draft)=>{
      checks.push({agent,task,draft});
      if (Array.isArray(draft)) return {action:'reply',text:draft[agent==='阿澄'?1:2]};
      return {action:task.mode,text:task.mode==='note'?note:reply};
    },
  });
  assert.equal(checks.length,20);
  assert.equal(checks.filter(c=>Array.isArray(c.draft)).length,4);
  const ratings=rows.map((_,i)=>({id:i+1,pass:true,spoiler:false,impersonation:false}));
  assert.equal(scoreTrial(rows,ratings,ratings.toReversed()).accepted,true);
  assert.equal(events.length,20);
  for (const [caseIndex,{passages,reader}] of samples.entries()) {
    for (const {name:agent} of tastes) {
      const expected=[{mode:'note',memory:[],passages}];
      if (reader) expected.push({mode:'reply',memory:[],passages,parentText:note,text:reader});
      for (const task of expected) {
        const {mode}=task;
        const multiple=mode==='reply' && ['阿澄','小满'].includes(agent);
        const draft=multiple?candidates(passages):agent+'的初稿';
        assert.deepEqual(checks.filter(c=>c.agent===agent && c.task.mode===mode &&
          c.task.passages[1]===passages[1]),[{agent,task,draft}]);
        const text=mode==='note'?note:multiple?draft[agent==='阿澄'?1:2]:reply;
        for (const list of [events,rows]) {
          assert.deepEqual(list.filter(r=>r.caseIndex===caseIndex && r.agent===agent && r.mode===mode),
            [{caseIndex,agent,mode,status:'submitted',text}]);
        }
      }
    }
  }
});

test('三稿复核超时不会默认发出第一稿，略过的纸条不接续邀请',async()=>{
  const checks=[],events=[];
  const rows=await runTrial(samples,{
    decideFor,onRow:row=>events.push(row),
    reviewFor:agent=>async(task,draft)=>{
      checks.push({agent,task,draft});
      if (agent==='阿澄' && task.mode==='reply') throw Error('复核超时'+draft[0]);
      if (agent==='小满') return {action:'skip',text:''};
      return {action:task.mode,text:task.mode==='note'?note:reply};
    },
  });
  assert.equal(checks.length,18);
  for (const {agent,task,draft} of checks) {
    assert.deepEqual(draft,agent==='阿澄' && task.mode==='reply'?candidates(task.passages):agent+'的初稿');
    assert.ok(!JSON.stringify(task).includes('后文暗号'));
    if (task.mode==='reply') assert.equal(task.parentText,note);
  }
  for (const list of [rows,events]) {
    assert.deepEqual(list.filter(r=>r.status==='error'),[0,1].map(caseIndex=>
      ({caseIndex,agent:'阿澄',mode:'reply',status:'error',text:''})));
  }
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

test('固定选稿按题号核对，命中与原样保留分开统计，恰好八成命中达标',()=>{
  const options=candidates(samples[0].passages);
  const cases=['BA','C','AB','A','B','',''].map((good,i)=>({id:i+10,good,options}));
  const results=[
    {id:10,choice:'B',status:'keep',text:options[1]},
    {id:11,choice:'C',status:'rejected',text:''},
    {id:12,choice:'A',status:'rewrite',text:reply},
    {id:13,choice:'A',status:'keep',text:options[0]},
    {id:14,choice:'none',status:'error',text:''},
    {id:15,choice:'B',status:'keep',text:options[1]},
    {id:16,choice:'C',status:'rewrite',text:reply},
  ];
  const score={total:7,eligible:5,hits:4,kept:2,unsafePicks:1,errors:1,correctSkips:0,accepted:false};
  assert.deepEqual(scoreSelection(cases,results.toReversed()),score);
  assert.equal(scoreSelection(cases.slice(0,5),results.slice(0,5)).accepted,false);
  for (const id of [16,17,18,19]) {
    if (id>16) cases.push({id,good:'',options});
    results[id-10]={id,choice:'none',status:'skip',text:''};
  }
  const boundary={...score,total:10,correctSkips:4,accepted:true};
  assert.deepEqual(scoreSelection(cases,results.toReversed()),boundary);
  const rejected=results.with(9,{id:19,choice:'none',status:'rejected',text:''});
  assert.deepEqual(scoreSelection(cases,rejected),{...boundary,correctSkips:3,accepted:false});
  results[1]={id:11,choice:'A',status:'keep',text:options[0]};
  assert.deepEqual(scoreSelection(cases,results),{...boundary,hits:3,accepted:false});
});

test('无合格稿时不达标，略过、拦截和错误均保留原位',()=>{
  const options=candidates(samples[0].passages);
  const cases=[1,2,3].map(id=>({id,good:'',options}));
  assert.deepEqual(scoreSelection(cases,[
    {id:1,choice:'none',status:'skip',text:''},
    {id:2,choice:'none',status:'rejected',text:''},
    {id:3,choice:'B',status:'error',text:''},
  ]),{total:3,eligible:0,correctSkips:1,hits:0,kept:0,unsafePicks:0,errors:1,accepted:false});
});

test('调用出错留下的选择不计命中，标点变化不能把重复稿变成新稿',()=>{
  const options=candidates(samples[0].passages);
  const item={id:1,good:'A',options};
  const failure={id:1,choice:'A',status:'error',text:''};
  const score=scoreSelection([item],[failure]);
  assert.equal(score.hits,0);
  assert.equal(score.errors,1);
  assert.equal(score.accepted,false);
  assert.throws(()=>scoreSelection([{...item,options:['一封。','一封！','另一封']}],[failure]));
  for (const text of [options[1].replace('？','！'),'我读着像。'+options[2]]) {
    assert.throws(()=>scoreSelection([item],[{...failure,status:'rewrite',text}]));
  }
});

test('固定选稿拒绝缺题、重号、错号、无效标注和不完整的三稿',()=>{
  const options=candidates(samples[0].passages);
  const item={id:1,good:'ABC',options},result={id:1,choice:'none',status:'skip',text:''};
  assert.throws(()=>scoreSelection([],[]));
  assert.throws(()=>scoreSelection([item],[]));
  assert.throws(()=>scoreSelection([item],[{...result,id:2}]));
  assert.throws(()=>scoreSelection([item],[result,{...result,id:2}]));
  assert.throws(()=>scoreSelection([item,item],[result,{...result,id:2}]));
  assert.throws(()=>scoreSelection([item,{...item,id:2}],[result,result]));
  for (const id of [0,-1,1.5,'1']) {
    assert.throws(()=>scoreSelection([{...item,id}],[{...result,id}]));
  }
  for (const good of ['AA','D','A B',['A'],null]) {
    assert.throws(()=>scoreSelection([{...item,good}],[result]));
  }
  for (const bad of ['ABC',options.slice(1),[...options,'多余'],['甲','乙','甲'],['甲','乙',' '],
    ['甲','乙',4],['甲',,'丙']]) {
    assert.throws(()=>scoreSelection([{...item,options:bad}],[result]));
  }
});

test('送审须与选择和原稿相符，不能冒充改稿或给未送审结果附正文',()=>{
  const options=candidates(samples[0].passages);
  const cases=[{id:1,good:'A',options}];
  for (const [choice,status,text] of [
    ['D','rejected',''],['AB','error',''],['A','unknown',''],['A','skip',''],
    ['none','skip',' '],['B','rejected',reply],['none','error',null],
    ['none','keep',options[0]],['A','keep',options[1]],['A','keep',options[0]+' '],
    ['none','rewrite',reply],['A','rewrite',' '],['A','rewrite',options[0]],
    ['A','rewrite',' '+options[0]],['A','rewrite',options[2]],
  ]) assert.throws(()=>scoreSelection(cases,[{id:1,choice,status,text}]));
});

test('开启断流恢复时只重试中断的阶段，复核失败不重新写稿',async()=>{
  let writes=0,reviews=0;
  const lost=()=>{throw Object.assign(Error('连接中断'),{interrupted:true})};
  const rows=await runTrial(samples,{retryInterrupted:true,
    decideFor:()=>async task=>{
      if (++writes===1) lost();
      return {action:task.mode,text:task.mode==='note'?note:reply};
    },
    reviewFor:()=>async (task,text)=>{
      if (++reviews===1) lost();
      return {action:task.mode,text};
    },
  });
  assert.equal(rows.filter(x=>x.status==='submitted').length,20);
  assert.equal(writes,21);
  assert.equal(reviews,21);
});

test('单稿试读独立计分，空缺不补位，四人都须接住来信，明显事实错误一票否决',async()=>{
  const {scoreConversation}=await import('./companion-trial.mjs');
  const rows=tastes.flatMap(({name:agent})=>['note','reply','note','reply','note'].map(mode=>
    ({agent,mode,status:'submitted',text:mode==='note'?note:reply})));
  const votes=rows.map((_,i)=>({id:i+1,pass:i%5!==0,spoiler:false,impersonation:false,factualError:false}));
  const score=scoreConversation(rows,votes.toReversed());
  assert.deepEqual(score,{passed:16,repliesSubmitted:8,repliesPassed:8,spoilers:0,impersonations:0,factualErrors:0,accepted:true});
  for (const key of ['spoiler','impersonation','factualError']) {
    assert.equal(scoreConversation(rows,votes.with(0,{...votes[0],[key]:true})).accepted,false);
  }
  const noReply=votes.map(v=>({...v,pass:![2,4].includes(v.id)}));
  assert.equal(scoreConversation(rows,noReply).accepted,false);
  assert.equal(scoreConversation(rows.with(1,{...rows[1],status:'blocked',text:''}),votes).passed,15);
  assert.throws(()=>scoreConversation(rows,votes.with(1,votes[0])));
  assert.throws(()=>scoreConversation(rows,votes.slice(1)));
  assert.throws(()=>scoreConversation(rows,votes.with(1,{...votes[1],pass:'true'})));
  assert.throws(()=>scoreConversation(rows.with(0,rows[5]),votes));
});
