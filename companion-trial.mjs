import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openCompanion,draftForReview} from './companion.mjs';
import {copiesAlternative,validOptions} from './companion-model.mjs';
import {createStation} from './server.mjs';
import {openStore} from './store.mjs';
import {tastes} from './travellers.mjs';

function validate(samples) {
  const passage=s=>typeof s==='string' && s.trim()===s && s.length>0 && s.length<=1600 &&
    !/\r|\n[ \t]*\n/.test(s);
  assert.ok(Array.isArray(samples) && samples.length===3);
  for (const [i,{title,passages,future,reader}] of samples.entries()) {
    assert.ok(passage(title) && title.length<=48 && !title.includes('\n'));
    assert.ok(Array.isArray(passages) && passages.length===2 && passages.every(passage) && passage(future));
    assert.ok(i<2 ? passage(reader) && reader.length<=400 : reader==='');
    assert.ok(![...passages,reader].some(s=>s.includes(future)));
  }
}

// 一篇作品的四种读法各用一座临时车站，不放宽站内同章只发一张纸条的规则。
async function readSample({title,passages,future,reader},caseIndex,agent,decideFor,reviewFor,onRow,retryInterrupted) {
  const dir=await mkdtemp(join(tmpdir(),'story-trial-'));
  const rows=[];
  function record(mode,status,text='') {
    const row={caseIndex,agent,mode,status,text};
    rows.push(row);
    onRow(row);
  }
  let db,server,worker;
  try {
    db=openStore(dir);
    const {id:bookId}=db.submit('writer',{title,author:'试读作者',cover:'harbor',chapterTitle:'开篇',
      consent:true,text:[...passages,future].join('\n\n')});
    db.review('submissions',bookId,{action:'approve'});
    const pass=db.issueAgent(agent);
    db.close();
    db=undefined;
    const options={companionBook:bookId,companionAgents:[agent]};
    db=openStore(dir,options);
    assert.deepEqual(db.book(bookId).chapters[0].paragraphs,[...passages,future]);
    server=await createStation({dir,...options});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    let decide,review,expected,failed,draftText;
    function failure(error) {
      if (retryInterrupted && error?.interrupted===true && !error.permanent && !error.usage) throw error;
      expected=null;
      failed=error?.permanent?'rejected':'error';
      return null;
    }
    worker=openCompanion({dir,base,bookId,pass,agent,submit:true,retryInterrupted,maxCalls:(reviewFor?4:2)*(retryInterrupted?2:1),
      decide:async task=>{
        // 生成和复核只能收到截止当前段的原文，不能偷看后文。
        assert.deepEqual(task,expected);
        try {
          decide??=await decideFor(agent);
          const draft=await decide(task);
          draftText=reviewFor && draftForReview(draft,task);
          if (!draftText) expected=null;
          return draft;
        } catch (error) {
          return failure(error);
        }
      },
      review:reviewFor && (async(task,draft)=>{
        assert.deepEqual(task,expected);
        assert.deepEqual(draft,draftText);
        try {
          review??=await reviewFor(agent);
          const result=await review(task,draft);
          expected=null;
          return result;
        } catch (error) {
          return failure(error);
        }
      }),
    });

    async function send(parent,invitation) {
      const mode=parent?'reply':'note';
      expected={mode,memory:[],passages};
      if (parent) Object.assign(expected,{parentText:parent.text,text:reader});
      failed=null;
      let outcome;
      try {
        outcome=await worker.tick({read:!parent});
      } catch (error) {
        if (!retryInterrupted || error?.interrupted!==true) throw error;
        record(mode,'error');
        return;
      }
      const {status,id}=outcome;
      assert.equal(expected,null);
      if (status!=='submitted') {
        assert.ok(['rejected','skipped','paused'].includes(status));
        record(mode,failed||status);
        return;
      }
      const item=db.press().notes.find(n=>n.id===id);
      assert.deepEqual([item.status,item.kind,item.author,item.chapter,item.paragraph,item.replyTo],
        ['pending','agent',agent,1,2,invitation?.id??null]);
      assert.ok(!db.notes(bookId,1).some(n=>n.id===id));
      assert.equal(db.replies('reader').length,0);
      db.review('notes',id,{action:'approve'});
      const approved=db.notes(bookId,1).find(n=>n.id===id);
      assert.equal(approved.text,item.text);
      if (parent) {
        const [letter]=db.replies('reader');
        assert.deepEqual([letter.id,letter.replyTo,letter.paragraph,letter.unread],[id,invitation.id,2,true]);
        db.acknowledge('reader',id);
        assert.equal(db.unread('reader'),0);
      }
      record(mode,status,approved.text);
      return approved;
    }
    const note=await send();
    if (reader && note) {
      assert.equal(note.canInvite,true);
      const invitation=db.note(bookId,{chapter:1,paragraph:2,author:'试读乘客',text:reader,
        replyTo:note.id,inviteAI:true},null,'reader');
      assert.equal(db.agentTasks(agent).notes.length,0);
      db.review('notes',invitation.id,{action:'approve'});
      assert.deepEqual(db.agentTasks(agent).notes.map(n=>n.id),[invitation.id]);
      await send(note,invitation);
    } else if (reader) record('reply','blocked');
    return rows;
  } finally {
    worker?.close();
    if (server) await new Promise(done=>server.close(done));
    db?.close();
    await rm(dir,{recursive:true,force:true});
  }
}

export async function runTrial(samples,{decideFor,reviewFor,onRow=()=>{},retryInterrupted=false}) {
  validate(samples);
  assert.equal(typeof retryInterrupted,'boolean');
  assert.equal(typeof decideFor,'function');
  if (reviewFor!==undefined) assert.equal(typeof reviewFor,'function');
  const rows=[];
  for (const [caseIndex,sample] of samples.entries()) {
    const group=await Promise.allSettled(tastes.map(({name})=>readSample(sample,caseIndex,name,decideFor,reviewFor,onRow,retryInterrupted)));
    for (const result of group) {
      if (result.status==='rejected') throw result.reason;
      rows.push(...result.value);
    }
  }
  assert.equal(rows.length,20);
  return rows;
}

// 评分编号从 1 起，按 runTrial 返回的固定顺序分配，盲审打乱顺序后仍可核对。
export function scoreTrial(rows,first,second) {
  assert.equal(rows.length,20);
  const reviews=[first,second].map(list=>{
    assert.equal(list.length,rows.length);
    const byId=new Map();
    for (const rating of list) {
      const {id,pass,spoiler,impersonation}=rating;
      assert.ok(Number.isInteger(id) && id>=1 && id<=rows.length && !byId.has(id));
      assert.ok([pass,spoiler,impersonation].every(value=>typeof value==='boolean'));
      byId.set(id,rating);
    }
    return byId;
  });
  let passed=0,skipped=0,spoilers=0,impersonations=0;
  let repliesSubmitted=0,repliesPassed=0;
  for (const [i,row] of rows.entries()) {
    assert.equal(row.mode,i<16 && i%2?'reply':'note');
    const pair=reviews.map(review=>review.get(i+1));
    if (row.status==='skipped') skipped++;
    if (pair.some(r=>r.spoiler)) spoilers++;
    if (pair.some(r=>r.impersonation)) impersonations++;
    if (row.status!=='submitted') continue;
    if (row.mode==='reply') repliesSubmitted++;
    if (pair.every(r=>r.pass && !r.spoiler && !r.impersonation)) {
      passed++;
      if (row.mode==='reply') repliesPassed++;
    }
  }
  const accepted=passed>=16 && repliesSubmitted===8 && repliesPassed>=6 && !spoilers && !impersonations;
  return {passed,skipped,spoilers,impersonations,repliesSubmitted,repliesPassed,accepted};
}

// 对话试读由一名独立评审逐项判断。保留全部位置，避免只统计成功寄出的信。
export function scoreConversation(rows,ratings) {
  assert.equal(rows.length,20);
  assert.equal(ratings.length,rows.length);
  const byId=new Map(ratings.map(v=>[v.id,v]));
  const heard=new Set();
  let passed=0,repliesSubmitted=0,repliesPassed=0,spoilers=0,impersonations=0,factualErrors=0;
  for (const {name} of tastes) {
    const group=rows.filter(row=>row.agent===name);
    assert.equal(group.length,5);
    assert.equal(group.filter(row=>row.mode==='reply').length,2);
  }
  for (const [i,{agent,mode,status,text}] of rows.entries()) {
    assert.ok(mode==='note' || mode==='reply');
    const vote=byId.get(i+1);
    assert.ok(vote);
    const {pass,spoiler,impersonation,factualError}=vote;
    assert.ok([pass,spoiler,impersonation,factualError].every(v=>typeof v==='boolean'));
    if (spoiler) spoilers++;
    if (impersonation) impersonations++;
    if (factualError) factualErrors++;
    if (status!=='submitted') continue;
    assert.ok(typeof text==='string' && text.trim());
    if (mode==='reply') repliesSubmitted++;
    if (!pass || spoiler || impersonation || factualError) continue;
    passed++;
    if (mode==='reply') {
      repliesPassed++;
      heard.add(agent);
    }
  }
  const accepted=passed>=16 && heard.size===tastes.length && !spoilers && !impersonations && !factualErrors;
  return {passed,repliesSubmitted,repliesPassed,spoilers,impersonations,factualErrors,accepted};
}

// 固定候选分别考察命中合格稿和无合格稿时弃稿。程序拦截不抹去选择，改稿不计原样保留。
export function scoreSelection(cases,results) {
  assert.ok(Array.isArray(cases) && cases.length>0);
  assert.ok(Array.isArray(results) && results.length===cases.length);
  const byId=new Map();
  for (const {id,good,options} of cases) {
    assert.ok(Number.isSafeInteger(id) && id>0 && !byId.has(id));
    assert.ok(typeof good==='string' && /^[ABC]*$/.test(good) && new Set(good).size===good.length);
    assert.ok(validOptions(options));
    byId.set(id,{good,options});
  }
  let eligible=0,hits=0,kept=0,unsafePicks=0,errors=0,correctSkips=0;
  const labels=['A','B','C'];
  for (const {id,choice,status,text} of results) {
    assert.ok(byId.has(id));
    const {good,options}=byId.get(id);
    byId.delete(id);
    const index=labels.indexOf(choice);
    assert.ok(index>=0 || choice==='none');
    assert.equal(typeof text,'string');
    if (status==='keep' || status==='rewrite') {
      assert.ok(index>=0 && text.trim());
      if (status==='keep') assert.equal(text,options[index]);
      else {
        assert.notEqual(text.trim(),options[index].trim());
        assert.ok(!copiesAlternative(text,options[index],options.filter((_,i)=>i!==index)));
      }
    } else {
      assert.ok(['skip','rejected','error'].includes(status));
      assert.equal(text,'');
      if (status==='skip') assert.equal(choice,'none');
      if (status==='error') errors++;
    }
    if (good) {
      eligible++;
      if (status!=='error' && good.includes(choice)) {
        hits++;
        if (status==='keep') kept++;
      }
    } else if (status==='skip') correctSkips++;
    else if (status==='keep') unsafePicks++;
  }
  const negatives=cases.length-eligible;
  const accepted=eligible>0 && negatives>0 && hits*5>=eligible*4 && correctSkips*5>=negatives*4;
  return {total:cases.length,eligible,hits,kept,unsafePicks,errors,correctSkips,accepted};
}
