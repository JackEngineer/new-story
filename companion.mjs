import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {openPrivate,hash} from './store.mjs';
import {tastes} from './travellers.mjs';

const dayAt=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const digest=value=>hash(JSON.stringify(value));
const flat=str=>str.replace(/[\p{P}\p{Z}\s]/gu,'');

// 每次只给出落笔处之前的原文。回到旧段落时，从原文重建当时的上下文。
function context(book,chapter,paragraph,letter) {
  const earlier=book.chapters.slice(Math.max(0,chapter-7),chapter-1).flatMap(c=>c.paragraphs.slice(-6));
  const current=book.chapters[chapter-1].paragraphs.slice(0,paragraph);
  const memory=earlier.concat(current.slice(0,-2)).slice(-6).map(p=>p.slice(-240));
  const passages=current.slice(-2).map(p=>p.slice(-1600));
  return letter ? {mode:'reply',memory,passages,parentText:letter.parentText,text:letter.text}
    : {mode:'note',memory,passages};
}

export function validDraft(result,task) {
  return result?.action===task.mode && !Object.hasOwn(result,'options') && typeof result.text==='string' && !!result.text.trim() &&
    [...result.text].length<=400 && !/[\x00-\x08\x0b-\x1f\x7f]/.test(result.text);
}

export function draftForReview(result,task) {
  if (validDraft(result,task)) return result.text.trim();
  if (task.mode==='reply' && result?.action==='reply' && !Object.hasOwn(result,'text') &&
      Array.isArray(result.options) && result.options.length===3 &&
      result.options.every(text=>validDraft({action:'reply',text},task) && [...text].length<=75)) {
    return result.options.map(s=>s.trim());
  }
  return null;
}

function acceptable(result,task) {
  if (!validDraft(result,task)) return false;
  const text=flat(result.text);
  return text.length>0 && ![...task.passages,...task.memory,task.text,task.parentText].filter(Boolean)
    .some(p=>text.length>=5 && flat(p).includes(text) || flat(p).length>=8 && text.includes(flat(p)));
}

// 注入 review 时，decide 只写初稿。初稿只在本轮内存里交给复核函数。
export function openCompanion({dir,base,bookId,pass,agent='拾针',decide,review,submit=false,maxCalls=0,
  clock=Date.now,fetchImpl=fetch,trial=false,localReading=false,retryInterrupted=false,maxCost=0,reserveCost=()=>0,actualCost=()=>0,
  reserveReviewCost=reserveCost,actualReviewCost=actualCost,reviewLimit=()=>0}) {
  const url=new URL(base);
  if (!tastes.some(t=>t.name===agent) || url.origin!==base || !(url.protocol==='https:' || url.hostname==='127.0.0.1' && url.protocol==='http:') ||
      typeof submit!=='boolean' || typeof retryInterrupted!=='boolean' || typeof localReading!=='boolean' ||
      !/^ns-[a-z0-9-]+$/.test(bookId) || !/^[\w-]{43}$/.test(pass) ||
      review!==undefined && typeof review!=='function' ||
      ![maxCalls,maxCost].every(n=>Number.isSafeInteger(n)&&n>=0)) throw Error('请检查车站地址、旅伴和额度。');
  const db=openPrivate(dir,'companion.sqlite');
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS running(id INTEGER PRIMARY KEY,holder TEXT,untilMs INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY,calls INTEGER,spent INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS work(
      key TEXT PRIMARY KEY,state TEXT NOT NULL, draft TEXT, retryAt INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const scope=[base,agent,bookId,submit];
  if (localReading) scope.push('local-reading');
  const key=(...args)=>digest([...scope,...args]);
  const record=k=>one('SELECT * FROM work WHERE key=?',k);
  const save=(k,state,draft=null,retryAt=0)=>run('INSERT OR REPLACE INTO work VALUES (?,?,?,?)',k,state,draft,retryAt);
  const period=()=>trial?'pilot':dayAt(clock());
  const usage=day=>one('SELECT calls,spent FROM usage WHERE day=?',day)||{calls:0,spent:0};
  const path='/api/books/'+bookId;
  async function request(route,data) {
    const headers={authorization:'Bearer '+pass};
    if (data) headers['content-type']='application/json';
    const res=await fetchImpl(base+route,{method:data?'POST':'GET',headers,redirect:'error',
      body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(10000)});
    if (!res.ok) throw Object.assign(Error('车站请求失败。'),{status:res.status});
    return res.json();
  }
  async function inbox() {
    const r=await request('/api/agent/tasks');
    if (r.agent!==agent || r.bookId!==bookId) return null;
    return r;
  }
  // 同章只分给一位旅伴，按作品轮换起点。来信始终交给原旅伴。
  function assigned(chapter,roster=[agent]) {
    const start=parseInt(hash(bookId).slice(0,8),16);
    return roster[(start+chapter-1)%roster.length]===agent;
  }
  async function select(read) {
    const tasks=await inbox(),letters=tasks?.notes;
    const valid=new Set((letters||[]).map(l=>key(l.id)));
    const pending=localReading?[]:db.prepare("SELECT key,draft,retryAt FROM work WHERE state='pending'").all();
    const cooling=new Set();
    for (const row of pending) {
      const draft=JSON.parse(row.draft);
      if (draft.scope!==key()) continue;
      // 旧版待重试稿可能已被车站收件，不复用，也不在相同编号下换稿。
      if (review && draft.reviewed!==true || draft.reply && !valid.has(row.key)) save(row.key,'closed');
      else if (row.retryAt>clock()) cooling.add(draft.chapter);
    }
    if (!letters) return {status:'disabled'};
    const letter=letters.find(n=>n.bookId===bookId && !cooling.has(n.chapter) &&
      !['skipped','preview','submitted','rejected','closed'].includes(record(key(n.id))?.state));
    const empty={status:cooling.size?'paused':'idle'};
    if (!letter && !read) return empty;
    const {book}=await request(path);
    if (book?.id!==bookId) return {status:'disabled'};
    if (letter) {
      const {chapter,paragraph,id}=letter;
      return {k:key(id),book,task:context(book,chapter,paragraph,letter),chapter,paragraph,replyTo:id};
    }
    // 章节摘要串联，前文变化后不沿用旧版的阅读进度。每章至多送审一张。
    let version='';
    for (const [index,c] of book.chapters.entries()) {
      const chapter=index+1;
      version=digest([version,c.paragraphs]);
      const k=key(chapter,version);
      const previous=record(k);
      if (cooling.has(chapter) || !assigned(chapter,tasks.roster)) continue;
      if (previous && previous.state!=='pending' && previous.state!=='reading') continue;
      const offset=previous?.state==='reading'?Number(previous.draft):0;
      const paragraph=previous?.state==='pending'?JSON.parse(previous.draft).paragraph:
        Math.min(offset+2,c.paragraphs.length);
      return {k,book,chapter,paragraph,last:paragraph===c.paragraphs.length,task:context(book,chapter,paragraph)};
    }
    return empty;
  }

  // 最后取信，避免重读原文期间读者撤销的邀请仍被交给模型。
  async function permitted({chapter,paragraph,replyTo},expected,book) {
    if (!book) {
      try { book=(await request(path)).book; }
      catch (e) { if (e.status===404) return false; throw e; }
    }
    if (book?.id!==bookId || !book.chapters[chapter-1]?.paragraphs[paragraph-1]) return false;
    const current=await inbox();
    if (!current) return false;
    const letter=replyTo && current.notes.find(n=>n.id===replyTo && n.bookId===bookId &&
      n.chapter===chapter && n.paragraph===paragraph);
    if (replyTo ? !letter : !assigned(chapter,current.roster)) return false;
    return digest(context(book,chapter,paragraph,letter))===expected;
  }

  // 每次模型请求独立续锁、预扣和结算。超时或进程退出时保留没有用量的预扣。
  const renew=holder=>run('UPDATE running SET untilMs=? WHERE holder=?',clock()+180000,holder).changes;
  async function call(holder,invoke,reserve,actual,next,recheck) {
    const needed=next===undefined?1:2;
    const total=reserve+(next??0);
    if (![reserve,total].every(n=>Number.isSafeInteger(n)&&n>=0) || total<reserve) throw Error('请核对预留额度。');
    if (!renew(holder)) return {status:'busy'};
    const day=period();
    // 开始前确认两次请求都可负担，只扣本次。后续按实际初稿复算。
    if (maxCalls<needed || maxCost<total || !run(`INSERT INTO usage VALUES (?,1,?)
      ON CONFLICT(day) DO UPDATE SET calls=calls+1,spent=spent+excluded.spent
      WHERE calls<=? AND spent<=?`,day,reserve,maxCalls-needed,maxCost-total).changes) return {status:'budget'};
    function settle(usage) {
      if (!usage) return;
      const cost=actual(usage);
      if (Number.isSafeInteger(cost) && cost>=0) run('UPDATE usage SET spent=spent+? WHERE day=?',cost-reserve,day);
    }
    let result;
    try { result=await invoke(); }
    catch (error) {
      if (retryInterrupted && recheck && error?.interrupted===true && !error.permanent && error.usage==null) {
        if (!await recheck()) return {status:'cancelled'};
        return call(holder,invoke,reserve,actual,next);
      }
      settle(error?.usage);
      if (!error?.permanent) throw error;
    }
    settle(result?.usage);
    return renew(holder)?{result}:{status:'busy'};
  }

  async function processOne(read,holder) {
    const job=await select(read);
    if (job.status) return job;
    const {k,chapter,paragraph,replyTo,task,last}=job;
    const previous=record(k);
    let draft=previous?.state==='pending'?JSON.parse(previous.draft):null;
    if (!draft) {
      const expected=digest(task);
      if (!await permitted(job,expected,job.book)) return {status:'cancelled'};
      const recheck=()=>permitted(job,expected);
      let attempt=await call(holder,()=>decide(task),reserveCost(task),actualCost,
        review?reviewLimit(task):undefined,recheck);
      const initial=review && draftForReview(attempt.result,task);
      if (initial) {
        if (!await recheck()) return {status:'cancelled'};
        attempt=await call(holder,()=>review(task,initial),reserveReviewCost(task,initial),
          usage=>actualReviewCost(usage,task),undefined,recheck);
      }
      if (attempt.status) return attempt;
      const {result}=attempt;
      if (result?.action==='skip' && result.text==='') {
        if (!replyTo && !last) save(k,'reading',String(paragraph));
        else save(k,'skipped');
        return {status:'skipped',chapter,paragraph};
      }
      if (!acceptable(result,task)) {
        save(k,'rejected');
        return {status:'rejected'};
      }
      const text=result.text.trim();
      if (!submit) {
        if (review && !await permitted(job,expected)) return {status:'cancelled'};
        save(k,'preview');
        return {status:'preview',chapter,paragraph,text};
      }
      draft={text,reviewed:!!review,scope:key(),chapter,paragraph,reply:!!replyTo,context:expected};
      // 临时站只送一次。发送结果不明或被限流也不跨会话重试，不把正文写入共用账本。
      if (localReading) save(k,'closed');
      else save(k,'pending',JSON.stringify(draft));
    }
    const {text}=draft;
    if (!await permitted(job,draft.context)) {
      save(k,'cancelled');
      return {status:'cancelled'};
    }
    try {
      const {note}=await request(path+'/notes',{chapter,paragraph,replyTo,text,taskKey:k});
      if (!note?.id || note.author!==agent || note.kind!=='agent' || note.bookId!==bookId ||
          note.chapter!==chapter || note.paragraph!==paragraph || note.text!==text) throw Error('请核对送审结果。');
      save(k,'submitted');
      return {status:'submitted',id:note.id,chapter,paragraph};
    } catch(e) {
      if (e.status===429) {
        if (!localReading) save(k,'pending',JSON.stringify(draft),clock()+3600000);
        return {status:'paused'};
      }
      if (![400,404,409].includes(e.status)) throw e;
      save(k,'rejected');
      return {status:'rejected'};
    }
  }

  return {
    async tick({read=true}={}) {
      if (typeof decide!=='function' || maxCalls===0) return {status:'disabled'};
      const holder=randomUUID(),now=clock();
      const lock=run(`INSERT INTO running VALUES(1,?,?)
        ON CONFLICT(id) DO UPDATE SET holder=excluded.holder,untilMs=excluded.untilMs
        WHERE running.untilMs<=?`,holder,now+180000,now);
      if (!lock.changes) return {status:'busy'};
      try { return await processOne(read,holder); }
      finally { run('DELETE FROM running WHERE holder=?',holder); }
    },
    usage:()=>usage(period()),
    close:()=>db.close(),
  };
}

// 单轮串行执行，慢请求不会叠加。只报告任务状态，预览文字不进运行日志。
export async function watchCompanion(worker,{signal,clock=Date.now,wait=delay,report=()=>{}}={}) {
  const minute=60000;
  let nextRead=0,failures=0;
  while (!signal?.aborted) {
    const now=clock(),read=now>=nextRead;
    try {
      const {status}=await worker.tick({read});
      if (read && status!=='busy') nextRead=now+15*minute;
      failures=0;
      report(status);
    } catch {
      failures=Math.min(failures+1,5);
      report('error');
    }
    if (signal?.aborted) break;
    const pause=Math.min(15,2**Math.max(0,failures-1))*minute;
    try { await wait(pause,undefined,{signal}); }
    catch (e) { if (!signal?.aborted) throw e; }
  }
}
